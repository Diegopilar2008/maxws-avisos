// MAXWS · robô de notificações
// Roda no GitHub a cada 5 minutos: procura quem tem lembrete agora e manda a notificação pelo Firebase.
'use strict';

const STEP = 5 * 60000;          // fatias de 5 minutos
const MAX_ATRASO = 120 * 60000;  // se o GitHub atrasar, ainda manda avisos de até 2 h atrás
const URL = 'https://max-ws.web.app/';
const TOKEN_RUIM = /registration-token-not-registered|invalid-registration-token|invalid-argument|mismatched-credential/;

const slotOf = t => Math.floor((t % 864e5) / STEP);  // 0..287, em UTC (igual ao app)

// frases das mensagens do dia (uma diferente por dia, para cada período)
const FRASES = {
  bd: [
    'Disciplina é escolher o que você quer mais, não o que quer agora.',
    'Pequenos passos todos os dias vencem grandes planos adiados.',
    'Hoje é um bom dia para cumprir o que você prometeu a si mesmo.',
    'Comece pelo mais simples. O resto vem no embalo.',
    'Seu eu do futuro agradece cada hábito de hoje.',
    'Não espere vontade. Comece e a vontade aparece.',
    'Um dia de cada vez, um hábito de cada vez.',
    'Acordar e cumprir: é assim que se constrói uma vida nova.',
    'Quem se supera hoje domina o amanhã.',
    'A sua sequência começa com a primeira coisa que você faz hoje.',
    'Constância é o superpoder de quem não desiste.',
    'O dia é seu. Faça ele valer a pena.',
    'Você não precisa ser o melhor, precisa ser melhor que ontem.',
    'Levanta, faz e confia no processo.'
  ],
  bt: [
    'Metade do dia já foi. A outra metade é a sua chance.',
    'Ainda dá tempo de fazer o dia de hoje contar.',
    'Consistência supera intensidade.',
    'Não precisa ser perfeito, precisa ser constante.',
    'Pausa rápida, respira e volta com tudo.',
    'Cada hábito concluído é um tijolo na sua nova versão.',
    'Foco no processo. O resultado vem.',
    'Feito é melhor que perfeito.',
    'A tarde também é lugar de vitória.',
    'Quem continua quando cansa é quem chega lá.',
    'Seu objetivo não tira folga. Nem você.',
    'Mais um passo agora vale mais que dez amanhã.',
    'Ninguém vê o esforço de hoje, mas todo mundo vê o resultado depois.',
    'Termine o que começou. Você consegue.'
  ],
  bn: [
    'Descansar também faz parte da evolução.',
    'Amanhã é uma nova chance de ser constante.',
    'Orgulhe-se de cada passo dado hoje.',
    'O sono de quem cumpriu o dia é o melhor sono.',
    'Errou hoje? Amanhã você recomeça mais forte.',
    'Cada dia cumprido é um degrau a mais.',
    'Desligue a tela, recarregue as energias e volte com tudo.',
    'A disciplina de hoje é a liberdade de amanhã.',
    'Você é feito do que repete todos os dias.',
    'Agradeça pelo dia e prepare o de amanhã.',
    'Grandes mudanças são feitas de dias comuns bem vividos.',
    'Boa noite. Amanhã a sequência continua.',
    'Quem planeja a noite ganha a manhã.',
    'Você foi mais longe hoje do que imagina.'
  ]
};
const fraseDo = (tipo, hoje) => {
  const L = FRASES[tipo], [y, m, d] = hoje.split('-').map(Number);
  return L[Math.floor(Date.UTC(y, m - 1, d) / 864e5) % L.length];
};
const primeiroNome = n => String(n || '').trim().split(/\s+/)[0].slice(0, 20);

// texto das mensagens de bom dia, boa tarde e boa noite
function saudacao(id, S, hoje, feitosN, total, prox) {
  const nome = primeiroNome(S.name), oi = nome ? ', ' + nome : '';
  if (id === '_bd') {
    return {
      title: '☀️ Bom dia' + oi + '! Bora evoluir 💪',
      body: (total ? `Hoje são ${total} ${total === 1 ? 'hábito' : 'hábitos'} te esperando. ` : '') + (prox ? `Comece por ${prox}. ` : '') + fraseDo('bd', hoje)
    };
  }
  if (id === '_bt') {
    const st = !total ? '' : feitosN >= total ? `Você já fez todos os ${total} hábitos de hoje! 🏆 ` : `Você já fez ${feitosN} de ${total} hábitos. Bora completar! `;
    return { title: '🌤️ Boa tarde' + oi + '!', body: st + fraseDo('bt', hoje) };
  }
  const st = !total ? '' : feitosN >= total ? `Dia completo: ${total} de ${total} hábitos! 🔥 ` : `Hoje você fez ${feitosN} de ${total} hábitos. `;
  return { title: '🌙 Boa noite' + oi + '!', body: st + fraseDo('bn', hoje) };
}

// aviso para quem não abriu o app no dia (null = abriu hoje, não manda)
function sumiu(S, hoje, tz, now) {
  if (S.vis && diaLocal(tz, S.vis) === hoje) return null;
  const nome = primeiroNome(S.name), dias = S.vis ? Math.floor((now - S.vis) / 864e5) : 0;
  return {
    title: '📲 ' + (nome ? nome + ', b' : 'B') + 'ora ter disciplina em dia!',
    body: (dias >= 2 ? `Faz ${dias} dias que você não aparece. ` : 'Você ainda não abriu o MAXWS hoje. ') +
      'Marque seus hábitos e tenha mais foco nas suas finanças 💰'
  };
}
function diaLocal(tz, t) {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: tz || 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(t));
  } catch (e) {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(t));
  }
}

let ERRS = {};  // falhas de envio da rodada (aparecem no painel do dono)
// dono principal e sócios (todos recebem os avisos de dono)
async function donosIds(db) {
  const ids = [];
  for (const pl of ['dono', 'socio']) {
    try { const q = await db.collection('premium').where('plan', '==', pl).limit(5).get(); ids.push(...q.docs.map(d => d.id)); } catch (e) { /* segue */ }
  }
  return [...new Set(ids)];
}
// v72: cada aviso também fica na central de notificações do app (o sino), mesmo se o celular não receber
async function caixa(db, uid, title, body, tag, link, now) {
  try {
    const r = db.doc('caixa/' + uid), s = await r.get();
    const L = (((s.exists && (s.data() || {}).L) || [])).filter(x => x && typeof x === 'object');
    L.unshift({ ti: String(title || '').slice(0, 80), tx: String(body || '').slice(0, 200), t: now, tg: String(tag || '').slice(0, 30), lk: String(link || '').slice(0, 120) });
    await r.set({ L: L.slice(0, 30), u: now });
  } catch (e) { /* a central é extra: nunca trava o aviso */ }
}
// v74: modo sério — título e texto das notificações e do e-mail sem emoji (MAXWS_EMOJI=1 só nos testes antigos)
const semEmoji = t => process.env.MAXWS_EMOJI === '1' ? String(t == null ? '' : t) : String(t == null ? '' : t).replace(/\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic}|[\u{1F3FB}-\u{1F3FF}])*\uFE0F?/gu, '').replace(/[ \t]{2,}/g, ' ').trim();
async function enviar(dp, uid, tokens, title, body, tag, link, ex) {
  const { fcm, db, FieldValue } = dp;
  title = semEmoji(title); body = semEmoji(body);
  if (!dp.semCaixa) await caixa(db, uid, title, body, tag, link, dp.now || Date.now());  // v81: aviso de mensagem não entra na central
  if (!tokens.length) return 0;
  const r = await fcm.sendEachForMulticast({
    tokens,
    webpush: {
      headers: { Urgency: 'high', TTL: '86400' },
      notification: Object.assign({ title, body, icon: URL + 'icon-192.png', badge: URL + 'icon-192.png', tag, renotify: true }, ex || {}),
      fcmOptions: { link: link || URL }
    }
  });
  const ruins = [];
  (r.responses || []).forEach((x, i) => {
    if (x.success) return;
    const c = String((x.error && x.error.code) || 'erro');
    ERRS[c] = (ERRS[c] || 0) + 1;
    if (TOKEN_RUIM.test(c)) ruins.push(tokens[i]);
  });
  if (ruins.length) {
    await db.doc('push/' + uid).set({ tk: FieldValue.arrayRemove(...ruins) }, { merge: true });
    ruins.forEach(t => { const i = tokens.indexOf(t); if (i >= 0) tokens.splice(i, 1); });
  }
  return r.successCount || 0;
}

// senha nova pedida pelo dono no painel (conta com número ou e-mail que esqueceu a senha)
async function senhas({ db, auth }) {
  if (!auth) return 0;
  let n = 0;
  try {
    const rs = await db.collection('resets').limit(20).get();
    for (const d of rs.docs) {
      const pw = String((d.data() || {}).pw || '');
      try {
        if (pw.length >= 6 && pw.length <= 64) { await auth.updateUser(d.id, { password: pw }); n++; }
      } catch (e) { console.log('falha na senha nova', e && (e.code || e.message)); }
      await db.doc('resets/' + d.id).delete();
    }
  } catch (e) { console.log('falha ao ler pedidos de senha', e && e.message); }
  if (n) console.log('MAXWS: senhas novas aplicadas', n);
  return n;
}

// aviso para todos (o dono escreve no painel; sai na hora ou no horário agendado)
async function avisosTodos(deps) {
  const { db } = deps;
  const now = deps.now || Date.now();
  let total = 0;
  try {
    const q = await db.collection('avisos').where('st', '==', 'pend').get();
    const prontos = q.docs.filter(d => +((d.data() || {}).at || 0) <= now + 60000);
    if (!prontos.length) return 0;
    const ps = await db.collection('push').get();
    const alvos = ps.docs.map(d => [d.id, ((d.data() || {}).tk || []).filter(Boolean)]).filter(x => x[1].length);
    for (const d of prontos) {
      const a = d.data() || {};
      await db.doc('avisos/' + d.id).set({ st: 'env' }, { merge: true });  // marca antes: nunca manda 2 vezes
      const para = a.so ? alvos.filter(x => x[0] === a.so) : alvos;  // "so": só uma pessoa (teste do dono ou "chamar de volta")
      const lk = a.lk === 'volta' ? URL + '?acao=volta' : undefined;
      let n = 0;
      for (let i = 0; i < para.length; i += 10) {
        const r = await Promise.all(para.slice(i, i + 10).map(([uid, tk]) =>
          enviar(deps, uid, tk, String(a.ti || 'MAXWS').slice(0, 60), String(a.tx || '').slice(0, 180), 'maxws-aviso-' + d.id, lk)
            .catch(e => { console.log('falha no aviso para uma pessoa', e && e.message); return 0; })));
        n += r.reduce((x, y) => x + y, 0);
      }
      await db.doc('avisos/' + d.id).set({ st: 'ok', n, fim: Date.now() }, { merge: true });
      total += n;
    }
  } catch (e) { console.log('falha no aviso para todos', e && e.message); }
  if (total) console.log('MAXWS: aviso para todos enviado para', total, 'celulares');
  return total;
}

// prêmio do mês: lembra o dono no começo do mês e avisa os vencedores quando ele entrega
const PRZ_INI = '2026-11';
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
function mesAnterior(dia) {
  const [y, m] = String(dia).split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}
async function premioMes(deps, meta) {
  const { db } = deps;
  const now = deps.now || Date.now();
  let n = 0;
  try {
    const ant = mesAnterior(diaLocal('America/Sao_Paulo', now));
    const ps = await db.doc('config/premio').get();
    const P = (ps.exists && ps.data()) || {};
    const upd = {};
    const tokens = async id => { const pd = await db.doc('push/' + id).get(); return ((pd.exists && (pd.data() || {}).tk) || []).filter(Boolean); };
    if (P.mes && Array.isArray(P.g) && meta.pw !== P.mes) {
      for (const w of P.g.slice(0, 3)) {
        const lugar = ['1º', '2º', '3º'][(w.p || 1) - 1] || 'top 3';
        try {
          const ganho = String(P.mes) >= '2026-12' && (w.p || 1) > 1 ? '7 dias de Premium' : '1 mês de Premium';   // v72: a partir de dezembro, 2º e 3º ganham 7 dias
          n += await enviar(deps, w.id, await tokens(w.id), '🏆 Você ganhou o prêmio do mês!',
            `Você ficou em ${lugar} no ranking de ${MESES[+P.mes.slice(5, 7) - 1] || P.mes} e ganhou ${ganho}. Parabéns! ⭐`, 'maxws-premio');
        } catch (e) { console.log('falha no aviso do prêmio', e && e.message); }
      }
      upd.pw = P.mes;
    }
    if (ant >= PRZ_INI && P.mes !== ant && meta.pl !== ant) {
      for (const dono of await donosIds(db)) {
        try {
          n += await enviar(deps, dono, await tokens(dono), '🏆 O ranking de ' + (MESES[+ant.slice(5, 7) - 1] || ant) + ' fechou!',
            'Toque para ver os 3 primeiros e entregar o prêmio no painel do dono.', 'maxws-premio-dono');
        } catch (e) { console.log('falha no lembrete do prêmio', e && e.message); }
      }
      upd.pl = ant;
    }
    if (Object.keys(upd).length) { await db.doc('meta/avisos').set(upd, { merge: true }); Object.assign(meta, upd); }
  } catch (e) { console.log('falha no prêmio do mês', e && e.message); }
  return n;
}

// v69: acha a conta do número direto no login (com ou sem o 9 na frente). null = não tem conta; erro de rede = tenta de novo
async function contaDoTel(deps, tel) {
  const { auth } = deps;
  if (!auth || typeof auth.getUserByEmail !== 'function') return null;
  const d = String(tel || '').replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '');
  if (d.length < 10) return null;
  const vs = [d];
  if (d.length === 11 && d[2] === '9') vs.push(d.slice(0, 2) + d.slice(3));
  if (d.length === 10) vs.push(d.slice(0, 2) + '9' + d.slice(2));
  for (const v of vs) {
    try {
      const u = await auth.getUserByEmail('55' + v + '@tel.max-ws.web.app');
      if (u && u.uid) return { uid: u.uid, tl: '55' + v };
    } catch (e) {
      if (!/user-not-found/.test(String(e && (e.code || e.message)))) throw e;
    }
  }
  return null;
}
// avisa o dono quando alguém pede senha nova (conta com número) e deixa a conta achada no pedido
async function pedidosSenha(deps) {
  const { db } = deps;
  const now = deps.now || Date.now();
  let n = 0;
  const q = await db.collection('pedsenha').get();
  const docs = q.docs.filter(d => /^55\d{10,11}$/.test(d.id));
  const confere = !!(deps.auth && typeof deps.auth.getUserByEmail === 'function');
  const achou = {};
  for (const d of docs) {
    const x = d.data() || {};
    if (x.ck) {
      achou[d.id] = !!x.uid;
      // v70: número sem conta (engano ou spam) some sozinho em 24 h
      if (!x.uid && now - x.ck > 864e5) { await db.doc('pedsenha/' + d.id).delete(); achou[d.id] = 'apagado'; }
      continue;
    }
    let c;
    try { c = await contaDoTel(deps, d.id); } catch (e) { console.log('falha ao procurar a conta do número', e && (e.code || e.message)); continue; }
    const up = { ck: now };
    if (c) {
      const ud = await db.doc('users/' + c.uid).get();
      const u = (ud.exists && ud.data()) || {};
      Object.assign(up, { uid: c.uid, tl: c.tl, nm: String(u.name || '').slice(0, 40) });
      // o dono não via essa conta na lista: corrige o aviso de cadastro
      const sr = db.doc('signups/' + c.uid), sd = await sr.get();
      if (!sd.exists) await sr.set({ name: up.nm, av: String(u.av || '').slice(0, 4), email: '', tel: c.tl, via: 'tel', t: +u.acc || now });
      else if (!(sd.data() || {}).tel) await sr.set({ tel: c.tl }, { merge: true });
    }
    await db.doc('pedsenha/' + d.id).set(up, { merge: true });
    achou[d.id] = !!c;
  }
  // v70: só avisa o dono de pedido com conta de verdade (sem robô de spam no celular dele)
  const pend = docs.filter(d => !(d.data() || {}).av && achou[d.id] !== 'apagado' && (!confere || d.id in achou));
  const novos = confere ? pend.filter(d => achou[d.id] === true) : pend;
  for (const d of pend) if (!novos.includes(d)) await db.doc('pedsenha/' + d.id).set({ av: now }, { merge: true });
  if (!novos.length) return 0;
  const t = novos.length === 1 ? '🔑 Alguém pediu senha nova' : '🔑 ' + novos.length + ' pedidos de senha nova';
  for (const dono of await donosIds(db)) {
    try { n += await enviar(deps, dono, await tokensDe(db, dono), t, 'Abra o painel do dono para criar a senha e mandar no WhatsApp.', 'maxws-senha'); } catch (e) { console.log('falha aviso de senha', e && e.message); }
  }
  for (const d of novos) await db.doc('pedsenha/' + d.id).set({ av: now }, { merge: true });
  return n;
}

// ---------- v71: 📧 chamar de volta por e-mail (o dono toca no botão; o robô manda pelo Gmail da MAXWS) ----------
const EM_FIM = Date.UTC(2027, 0, 1, 3, 0);    // promoção até 31/12 23:59 (Brasília)
const EM_DIA = 300;                            // no máximo 300 e-mails por dia (o Gmail grátis deixa 500)
const EM_RODADA = 30;                          // por rodada do robô (a cada 5 minutos)
const EM_PAUSA = 7 * 864e5;                    // quem recebeu fica 7 dias sem receber outro
const EM_SUMIU = 3 * 864e5;                    // "sumidos": 3 dias ou mais sem abrir o app
const emNome = n => { const p = String(n || '').trim().split(/\s+/)[0] || ''; return p ? p.charAt(0).toUpperCase() + p.slice(1).toLowerCase() : ''; };
const emData = t => { const d = new Date(t - 3 * 3600e3); return String(d.getUTCDate()).padStart(2, '0') + '/' + String(d.getUTCMonth() + 1).padStart(2, '0'); };
// o texto de cada modelo (o painel do dono mostra o mesmo texto na prévia)
function emTexto(tpl, nome, ate, sair) {
  const oi = nome ? 'Oi, ' + nome + '!' : 'Oi!';
  const fim = '\n\nUm abraço,\nDiego · MAXWS\n\nNão quer mais receber nossos e-mails? Toque aqui: ' + sair;
  if (tpl === 'volta') return {
    subject: 'Sentimos sua falta no MAXWS',
    text: oi + '\n\nFaz alguns dias que você não aparece no MAXWS, e tudo bem: todo mundo tem semanas corridas.\n\n'
      + 'O importante é não parar de vez. Que tal voltar hoje e marcar só 1 hábito? Leva menos de 1 minuto e já recomeça a sua sequência.\n\n'
      + 'Entre por aqui: https://max-ws.web.app' + fim
  };
  if (tpl === 'presente') return {
    subject: '🎁 Você ganhou 7 dias de Premium no MAXWS',
    text: oi + '\n\nAqui é da equipe MAXWS. Vi que você criou sua conta no app e queria te chamar de volta.\n\n'
      + 'Para isso, liberei 7 dias de Premium grátis para você, até ' + ate + '. Não precisa fazer nada: é só entrar.\n\n'
      + 'O app também ficou melhor: o cadastro está mais rápido e, se você esquecer a senha, agora dá para recuperar pelo e-mail ou pelo WhatsApp.\n\n'
      + 'Entre por aqui: https://max-ws.web.app\nDica: quando entrar, ative as notificações para receber os lembretes dos seus hábitos.' + fim
  };
  return {
    subject: 'Seu MAXWS está te esperando (promoção até 31/12)',
    text: oi + '\n\nAqui é da equipe MAXWS. Você criou sua conta no app e queria te avisar de uma coisa antes que acabe:\n\n'
      + 'Até 31/12, o MAXWS completo está por R$ 9,90 (o preço normal é R$ 19,90). A partir de 1/1, volta para R$ 19,90.\n\n'
      + 'Veja tudo o que vem no app: https://maxws-oficial.web.app\n\nJá tem conta? É só entrar com o mesmo login: https://max-ws.web.app\n\n'
      + 'Qualquer dúvida, é só responder este e-mail.' + fim
  };
}
const emToken = () => require('crypto').randomBytes(15).toString('base64').replace(/[^a-z0-9]/gi, '').toLowerCase().padEnd(20, '0').slice(0, 20);
const emOk = e => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e) && !/@tel\.max-ws\.web\.app$/i.test(e);
async function emailsVolta(deps) {
  const { db } = deps;
  const now = deps.now || Date.now();
  const q = await db.collection('emails').get();
  const jobs = q.docs.map(d => Object.assign({ id: d.id }, d.data() || {})).filter(j => j.id !== 'auto' && (!j.st || j.st === 'enviando')).sort((a, b) => (a.t || 0) - (b.t || 0));
  // o painel mostra se o envio está ligado
  const mr = db.doc('meta/email'), ms = await mr.get(), M = (ms.exists && ms.data()) || {};
  const on = !!deps.mailer;
  if (M.on !== on) await mr.set({ on, t: now }, { merge: true });
  if (!jobs.length) return 0;
  const job = jobs[0];
  const jr = db.doc('emails/' + job.id);
  if (!on) { await jr.set({ st: 'sem_config', fim: now }, { merge: true }); return 0; }
  if (job.tpl !== 'presente' && job.tpl !== 'promo') { await jr.set({ st: 'erro', err: 'modelo inválido', fim: now }, { merge: true }); return 0; }
  if (job.tpl === 'promo' && now >= EM_FIM) { await jr.set({ st: 'erro', err: 'a promoção acabou em 31/12', fim: now }, { merge: true }); return 0; }
  // limite do dia
  const hoje = emData(now) + '/' + new Date(now - 3 * 3600e3).getUTCFullYear();
  let feitosHoje = M.d === hoje ? +M.n || 0 : 0;
  const cota = Math.min(EM_RODADA, EM_DIA - feitosHoje);
  if (cota <= 0) { await jr.set({ st: 'enviando', esp: 'limite do dia (300). Continua amanhã.' }, { merge: true }); return 0; }
  // quem recebe: tem e-mail de login, não é dono/sócio, não saiu da lista, não recebeu nos últimos 7 dias, não é Premium
  const donos = new Set(await donosIds(db));
  const todos = async c => { const m = {}; (await db.collection(c).get()).docs.forEach(d => { m[d.id] = d.data() || {}; }); return m; };
  const [SG, EXP, LOG, SAIR, PREM] = [await todos('signups'), await todos('expulsos'), await todos('emlog'), await todos('emsair'), await todos('premium')];
  const ids = Object.keys(SG).filter(id => !donos.has(id) && !EXP[id]);
  const mails = {};
  if (deps.auth && typeof deps.auth.getUsers === 'function') {
    for (let i = 0; i < ids.length; i += 100) {
      const r = await deps.auth.getUsers(ids.slice(i, i + 100).map(uid => ({ uid })));
      (r.users || []).forEach(u => { mails[u.uid] = String(u.email || '').toLowerCase(); });
    }
  } else if (deps.auth && typeof deps.auth.getUser === 'function') {
    for (const id of ids) { try { const u = await deps.auth.getUser(id); mails[id] = String((u && u.email) || '').toLowerCase(); } catch (e) { /* conta apagada */ } }
  } else ids.forEach(id => { mails[id] = String(SG[id].email || '').toLowerCase(); });
  const fila = [];
  let tot = 0;
  for (const id of ids) {
    const email = mails[id] || '';
    if (!emOk(email)) continue;   // sem login com e-mail (número, sem login ou conta apagada)
    const L = LOG[id] || {}, p = PREM[id] || null;
    if (L.k && SAIR[L.k]) continue;
    if (p && (p.plan === 'dono' || p.plan === 'socio' || (p.plan === 'fundador' && !p.until))) continue;
    if (p && (p.tier || 'premium') === 'premium' && p.until && p.until > now && !(L.j === job.id)) continue;
    if (L.j === job.id) { tot++; continue; }                 // já recebeu (ou falhou) neste envio
    if ((L.t && now - L.t < EM_PAUSA)) continue;             // recebeu outro há pouco
    const us = await db.doc('users/' + id).get();
    if (!us.exists) continue;
    const U = us.data() || {};
    if (job.pub !== 'todos' && now - (+U.vis || +U.acc || 0) < EM_SUMIU) continue;
    tot++;
    fila.push({ id, email, nome: emNome(SG[id].name || U.name), L, p });
  }
  let env = 0, fal = 0, err = '';
  for (const r of fila.slice(0, cota)) {
    const k = r.L.k || emToken();
    const sair = URL + '?sair=' + k;
    const ate = emData(now + 7 * 864e5);
    const m = emTexto(job.tpl, r.nome, ate, sair);
    try {
      await deps.mailer.send({ to: r.email, subject: semEmoji(m.subject), text: m.text, headers: { 'List-Unsubscribe': '<' + sair + '>' } });
    } catch (e) {
      const c = String((e && (e.code || e.responseCode)) || '') + ' ' + String((e && e.message) || '');
      if (/EAUTH|535|534|Invalid login|Username and Password/i.test(c)) { await jr.set({ st: 'erro', err: 'o Gmail recusou a senha de app. Rode o email.sh de novo.', fim: now }, { merge: true }); return env; }
      fal++; err = c.slice(0, 120);
      await db.doc('emlog/' + r.id).set({ f: now, j: job.id, k }, { merge: true });   // não tenta de novo neste envio
      continue;
    }
    env++;
    await db.doc('emlog/' + r.id).set({ t: now, tpl: job.tpl, k, j: job.id }, { merge: true });
    if (job.tpl === 'presente') {
      await db.doc('premium/' + r.id).set({ tier: 'premium', plan: 'bonus', until: now + 7 * 864e5, name: String((r.p && r.p.name) || r.nome || '').slice(0, 40), t: now }, { merge: true });
    }
  }
  feitosHoje += env;
  await mr.set({ on, d: hoje, n: feitosHoje, t: now }, { merge: true });
  const resto = fila.length - env - fal;
  const up = { st: resto > 0 ? 'enviando' : 'ok', env: (+job.env || 0) + env, fal: (+job.fal || 0) + fal, tot: Math.max(+job.tot || 0, tot), esp: '' };
  if (err) up.err = err;
  if (resto <= 0) up.fim = now;
  await jr.set(up, { merge: true });
  return env;
}

// ---------- v104: 💌 e-mail automático de volta (o dono principal liga no painel: documento emails/auto) ----------
const EA_SUMIU = 5 * 864e5;    // não abre o app há 5 dias ou mais
const EA_MAX = 30 * 864e5;     // sumiu há mais de 30 dias: fica de fora (não insiste)
const EA_HORA = 10;            // começa às 10h (Brasília); uma passada por dia
async function emailsAuto(deps) {
  const { db } = deps;
  const now = deps.now || Date.now();
  const ar = db.doc('emails/auto'), as = await ar.get();
  if (!as.exists) return 0;
  const A = as.data() || {};
  if (A.tpl !== 'volta' || A.pub !== 'auto') return 0;
  const LH = horaLocal('America/Sao_Paulo', now);
  if (LH.h < EA_HORA || A.dia === LH.dia) return 0;
  if (!deps.mailer) { if (A.st !== 'sem_config') await ar.set({ st: 'sem_config' }, { merge: true }); return 0; }
  const mr = db.doc('meta/email'), ms = await mr.get(), M = (ms.exists && ms.data()) || {};
  const hoje = emData(now) + '/' + new Date(now - 3 * 3600e3).getUTCFullYear();
  let feitosHoje = M.d === hoje ? +M.n || 0 : 0;
  const cota = Math.min(EM_RODADA, EM_DIA - feitosHoje);
  if (cota <= 0) return 0;                                   // limite do dia: tenta de novo na próxima rodada
  const donos = new Set(await donosIds(db));
  const todos = async c => { const m = {}; (await db.collection(c).get()).docs.forEach(d => { m[d.id] = d.data() || {}; }); return m; };
  const [SG, EXP, LOG, SAIR, PREM] = [await todos('signups'), await todos('expulsos'), await todos('emlog'), await todos('emsair'), await todos('premium')];
  const ids = Object.keys(SG).filter(id => !donos.has(id) && !EXP[id]);
  const mails = {};
  if (deps.auth && typeof deps.auth.getUsers === 'function') {
    for (let i = 0; i < ids.length; i += 100) {
      const r = await deps.auth.getUsers(ids.slice(i, i + 100).map(uid => ({ uid })));
      (r.users || []).forEach(u => { mails[u.uid] = String(u.email || '').toLowerCase(); });
    }
  } else ids.forEach(id => { mails[id] = String(SG[id].email || '').toLowerCase(); });
  const fila = [];
  for (const id of ids) {
    const email = mails[id] || '';
    if (!emOk(email)) continue;
    const L = LOG[id] || {}, p = PREM[id] || null;
    if (L.k && SAIR[L.k]) continue;                                   // pediu para sair
    if (p && (p.plan === 'dono' || p.plan === 'socio')) continue;
    if (L.t && now - L.t < EM_PAUSA) continue;                        // recebeu outro e-mail há pouco
    const us = await db.doc('users/' + id).get();
    if (!us.exists) continue;
    const U = us.data() || {}, vis = +U.vis || +U.acc || 0;
    if (!vis || now - vis < EA_SUMIU || now - vis > EA_MAX) continue;
    if ((+L.v || 0) > vis || (+L.vf || 0) > vis) continue;           // já recebeu (ou falhou) neste sumiço
    fila.push({ id, email, nome: emNome(SG[id].name || U.name), L });
  }
  let env = 0, fal = 0, err = '';
  for (const r of fila.slice(0, cota)) {
    const k = r.L.k || emToken();
    const sair = URL + '?sair=' + k;
    const m = emTexto('volta', r.nome, '', sair);
    try {
      await deps.mailer.send({ to: r.email, subject: semEmoji(m.subject), text: m.text, headers: { 'List-Unsubscribe': '<' + sair + '>' } });
    } catch (e) {
      const c = String((e && (e.code || e.responseCode)) || '') + ' ' + String((e && e.message) || '');
      if (/EAUTH|535|534|Invalid login|Username and Password/i.test(c)) { await ar.set({ st: 'erro', err: 'o Gmail recusou a senha de app. Rode o email.sh de novo.' }, { merge: true }); return env; }
      fal++; err = c.slice(0, 120);
      await db.doc('emlog/' + r.id).set({ vf: now, k }, { merge: true });
      continue;
    }
    env++;
    await db.doc('emlog/' + r.id).set({ t: now, tpl: 'volta', k, v: now }, { merge: true });
  }
  feitosHoje += env;
  if (env) await mr.set({ d: hoje, n: feitosHoje, t: now }, { merge: true });
  const resto = fila.length - env - fal;
  const up = { st: 'ok', env: (+A.env || 0) + env, fal: (+A.fal || 0) + fal, err: err || '' };
  if (env) up.ult = now;
  if (resto <= 0) up.dia = LH.dia;                                   // terminou o dia
  await ar.set(up, { merge: true });
  return env;
}

// ---------- v113: ✅ botão "Feito" no lembrete de cada hábito (o app marca pelo link ?acao=f_AAAAMMDD_id) ----------
function botaoFeito(dia, id) {
  const a = 'f_' + String(dia || '').replace(/-/g, '') + '_' + String(id || '');
  if (!/^f_\d{8}_[A-Za-z0-9_-]+$/.test(a) || a.length > 40) return undefined;
  return { actions: [{ action: 'feito', title: '✓ Feito' }], data: { acao: a } };
}

// ---------- v113: 🎄 notificação de Natal (25/12, 9h) e 🎆 de Ano Novo (1/1, 10h), uma vez só para todos ----------
const FESTAS = {
  '12-25': { h: 9, ti: '🎄 Feliz Natal!', tx: 'Obrigado por estar com a gente este ano. Que seu Natal seja cheio de paz e alegria 💜' },
  '01-01': { h: 10, ti: '🎆 Feliz Ano Novo!', tx: 'Ano novo, hábitos novos. O Desafio de Ano Novo começou hoje: abra o MAXWS e entre 💪' }
};
async function festas(deps) {
  const { db } = deps;
  const now = deps.now || Date.now();
  const L = horaLocal('America/Sao_Paulo', now), F = FESTAS[L.dia.slice(5)];
  if (!F || L.h < F.h) return 0;
  const mr = db.doc('meta/festas'), ms = await mr.get(), M = (ms.exists && ms.data()) || {};
  if (M[L.dia]) return 0;
  await mr.set({ [L.dia]: now }, { merge: true });                 // marca antes: nunca manda 2 vezes
  const ps = await db.collection('push').get();
  const alvos = ps.docs.map(d => [d.id, ((d.data() || {}).tk || []).filter(Boolean)]).filter(x => x[1].length);
  let n = 0;
  for (let i = 0; i < alvos.length; i += 10) {
    const r = await Promise.all(alvos.slice(i, i + 10).map(([uid, tk]) =>
      enviar(deps, uid, tk, F.ti, F.tx, 'maxws-festa-' + L.dia, URL).catch(e => { console.log('falha na festa para uma pessoa', e && e.message); return 0; })));
    n += r.reduce((x, y) => x + y, 0);
  }
  await mr.set({ [L.dia + '_n']: n }, { merge: true });
  return n;
}

// ---------- v72: 📊 relatório do mês (aviso no dia 1º) e 🧪 notificação de teste ----------
async function relatorioMes(deps, meta) {
  const { db } = deps;
  const now = deps.now || Date.now();
  meta = meta || {};
  const sp = horaLocal('America/Sao_Paulo', now);
  const dd = sp.dia.slice(8, 10);
  if (dd !== '01' && !(dd === '02' && sp.h < 3)) return 0;   // dia 1º (com folga para outros fusos)
  if (typeof meta.rmt === 'number' && now - meta.rmt < 20 * 60000) return 0;
  await db.doc('meta/avisos').set({ rmt: now }, { merge: true });
  meta.rmt = now;
  let n = 0;
  try {
    const ps = await db.collection('push').get();
    for (const d of ps.docs) {
      const p = d.data() || {}, uid = d.id, tokens = (p.tk || []).filter(Boolean);
      if (!tokens.length) continue;
      const L = horaLocal(p.tz, now);
      if (L.dia.slice(8, 10) !== '01' || L.h < 10 || L.h >= 22) continue;   // às 10 h do dia 1º, na hora da pessoa
      const ym = mesAnterior(L.dia);
      try {
        const rf = db.doc('relmes/' + uid), rs = await rf.get();
        if (rs.exists && (rs.data() || {}).m === ym) continue;
        await rf.set({ m: ym, t: now });   // marca antes: nunca manda 2 vezes no mesmo mês
        const us = await db.doc('users/' + uid).get();
        if (!us.exists) continue;
        const S = us.data() || {};
        const tem = (Array.isArray(S.fin) ? S.fin : []).some(x => x && typeof x.d === 'string' && x.d.slice(0, 7) === ym);
        if (!tem) continue;
        const nome = String(S.name || '').trim().split(' ')[0].slice(0, 20);
        const mes = MESES[+ym.slice(5, 7) - 1] || ym;
        n += await enviar(deps, uid, tokens, '📊 ' + (nome ? nome + ', seu' : 'Seu') + ' relatório de ' + mes + ' chegou',
          'Veja quanto você gastou, quanto sobrou e para onde foi o dinheiro no mês.', 'maxws-relatorio', URL + '?card=relatorio');
      } catch (e) { console.log('falha no relatório do mês para uma pessoa', e && e.message); }
    }
  } catch (e) { console.log('falha no relatório do mês', e && e.message); }
  if (n) console.log('MAXWS: relatórios do mês enviados', n);
  return n;
}
async function testesPush(deps) {
  const { db } = deps;
  const now = deps.now || Date.now();
  let n = 0;
  const q = await db.collection('pnteste').get();
  for (const d of q.docs) {
    const x = d.data() || {};
    try {
      if (now - (+x.t || 0) < 864e5) {
        n += await enviar(deps, d.id, await tokensDe(db, d.id), '🧪 Teste do MAXWS', 'Chegou! As notificações do robô estão funcionando neste celular.', 'maxws-teste');
      }
    } catch (e) { console.log('falha no teste de notificação', e && e.message); }
    await db.doc('pnteste/' + d.id).delete();
  }
  return n;
}

// ---------- v73: 📅 datas importantes (cai hoje? todo mês, todo ano ou uma vez) ----------
function dataCai(x, dia) {
  if (!x || !/^\d{4}-\d\d-\d\d$/.test(x.d || '') || !String(x.n || '').trim() || dia < x.d) return false;
  if (x.r === 'a') {
    if (x.d.slice(5) === dia.slice(5)) return true;
    const y = +dia.slice(0, 4), bis = y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);
    return x.d.slice(5) === '02-29' && dia.slice(5) === '02-28' && !bis;
  }
  if (x.r === 'm') {
    const [y, m, d] = dia.split('-').map(Number), nd = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return d === Math.min(+x.d.slice(8, 10), nd);
  }
  return x.d === dia;
}
// indique um amigo: depois de 3 dias de uso do amigo, os dois ganham 7 dias de Premium
async function indicacoes(deps) {
  const { db } = deps;
  const now = deps.now || Date.now();
  let n = 0;
  try {
    const q = await db.collection('refs').where('st', '==', 'pend').get();
    for (const r of q.docs) {
      const R = r.data() || {};
      const u = await db.doc('users/' + r.id).get();
      const logs = (u.exists && (u.data() || {}).logs) || {};
      if (Object.keys(logs).filter(k => (logs[k] || []).length).length < 3) continue;
      if (deps.auth && typeof deps.auth.getUser === 'function') {
        let au = null;
        try { au = await deps.auth.getUser(r.id); } catch (e) { continue; }
        const criado = Date.parse((au && au.metadata && au.metadata.creationTime) || '') || now;
        if (!au || !(au.providerData || []).length || now - criado < 3 * 864e5) continue;
      }
      const ganhos = await db.collection('refs').where('by', '==', R.by).where('st', '==', 'ok').get();
      const noMes = ganhos.docs.filter(d => ((d.data() || {}).tok || 0) > now - 30 * 864e5).length;
      for (const id of [R.by, r.id]) {
        if (!id) continue;
        if (id === R.by && noMes >= 5) continue;
        const ps = await db.doc('premium/' + id).get();
        const p = (ps.exists && ps.data()) || null;
        if (p && (p.plan === 'dono' || p.plan === 'socio' || (p.plan === 'fundador' && !p.until))) continue;
        const on = p && (p.tier || 'premium') === 'premium' && p.until && p.until > now;
        await db.doc('premium/' + id).set({ tier: 'premium', plan: on ? (p.plan || 'mensal') : 'bonus', until: (on ? p.until : now) + 7 * 864e5, name: String((p && p.name) || (id === r.id ? R.name : '') || '').slice(0, 40), t: now }, { merge: true });
        const pd = await db.doc('push/' + id).get();
        const tk = ((pd.exists && (pd.data() || {}).tk) || []).filter(Boolean);
        try { n += await enviar(deps, id, tk, '🎁 Você ganhou 7 dias de Premium!', id === r.id ? 'Presente da sua indicação no MAXWS. Aproveite! ⭐' : 'Seu amigo ' + String(R.name || '').slice(0, 30) + ' já está firme no MAXWS. Valeu por indicar! ⭐', 'maxws-ref'); } catch (e) { console.log('falha aviso indicação', e && e.message); }
      }
      await db.doc('refs/' + r.id).set({ st: 'ok', tok: now }, { merge: true });
    }
  } catch (e) { console.log('falha nas indicações', e && e.message); }
  return n;
}

// ---------- v38: 🎁 7 dias de Premium grátis para quem cria conta ----------
const TESTE_DIAS = 7;
async function testes(deps, meta) {
  const { db } = deps;
  const now = deps.now || Date.now();
  let n = 0;
  if (typeof meta.tr !== 'number') { meta.tr = now; return 0; }  // primeira vez: só contas novas daqui para frente
  let ate = meta.tr;
  try {
    const cs = await db.doc('config/teste').get();
    const C = (cs.exists && cs.data()) || {};
    if (!C.ini) { meta.tr = now; return 0; }  // o dono nunca ligou o teste grátis
    const dentro = t => t >= (+C.ini || 0) && (!C.ate || t <= +C.ate);
    const dias = +C.d === 30 ? 30 : TESTE_DIAS;   // v87: 7 dias ou 1 mês, como o dono ligou
    const q = await db.collection('signups').where('t', '>', meta.tr - 10 * 60000).get();
    for (const d of q.docs) {
      const s = d.data() || {}, t = +s.t || 0;
      if (!t) continue;
      ate = Math.max(ate, Math.min(t, now));
      if (now - t > dias * 864e5 || !dentro(t)) continue;
      const ps = await db.doc('premium/' + d.id).get();
      if (ps.exists) continue;  // já tem plano (pago, bônus, dono, bloqueado ou teste antigo)
      await db.doc('premium/' + d.id).set({ tier: 'premium', plan: 'teste', until: t + dias * 864e5, name: String(s.name || '').slice(0, 40), t: now, src: 'teste' });
      n++;
    }
  } catch (e) { console.log('falha no teste grátis', e && e.message); }
  meta.tr = ate;
  if (n) console.log('MAXWS: teste grátis liberado para', n);
  return n;
}

// ---------- v38: 💰 vendas da Cakto -> Premium liberado sozinho ----------
const CK_API = 'https://api.cakto.com.br/public_api/';
const emOf = v => String(v || '').trim().toLowerCase();
// mensal (33 dias, dá folga para a renovação), anual (366 dias) ou vitalício
function planoDaVenda(o) {
  const nome = String((o.product && o.product.name) || '');
  const amt = parseFloat(o.amount || o.baseAmount || 0) || 0;
  const per = +o.subscription_period || 0;
  if (/vital[ií]cio|fundador/i.test(nome) || (o.type === 'unique' && amt >= 100)) return ['fundador', 0];
  if (per >= 300 || per === 12 || /anual/i.test(nome) || amt >= 60) return ['anual', 365];
  return ['mensal', 30];
}
const ckErr = (msg, code) => Object.assign(new Error(msg), { ck: code });
async function ckToken(deps, cfg, now) {
  const { db } = deps, f = deps.fetch || fetch;
  const ts = await db.doc('dono/caktotk').get();
  const T = (ts.exists && ts.data()) || {};
  if (T.tk && T.id === cfg.id && T.exp > now + 120000) return T.tk;  // reaproveita (o token vale 10 horas)
  const r = await f(CK_API + 'token/', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: cfg.id, client_secret: cfg.sec }).toString()
  });
  if (r.status === 400 || r.status === 401 || r.status === 403) throw ckErr('token ' + r.status, 'chave inválida');
  if (!r.ok) throw ckErr('token ' + r.status, 'Cakto respondeu ' + r.status);
  const k = await r.json();
  if (!k || !k.access_token) throw ckErr('sem token', 'chave inválida');
  await db.doc('dono/caktotk').set({ tk: k.access_token, exp: now + (+k.expires_in || 36000) * 1000, id: cfg.id });
  return k.access_token;
}
async function uidDoEmail(deps, email) {
  const { db, auth } = deps;
  if (!email) return null;
  if (auth) { try { const u = await auth.getUserByEmail(email); if (u && u.uid) return u.uid; } catch (e) { /* sem login com esse e-mail */ } }
  // v66: não usa mais o e-mail do perfil/cadastro (qualquer um pode digitar o e-mail de outra pessoa).
  // Sem login com esse e-mail, a venda fica pendente para o dono liberar no painel.
  void db;
  return null;
}
async function tokensDe(db, id) {
  const pd = await db.doc('push/' + id).get();
  return ((pd.exists && (pd.data() || {}).tk) || []).filter(Boolean);
}
// libera o Premium da compra; não mexe em dono, vitalício ou expulso. Devolve true se liberou.
async function liberarCompra(deps, uid, venda, now) {
  const { db } = deps;
  const ps = await db.doc('premium/' + uid).get();
  const p = (ps.exists && ps.data()) || null;
  if (p && (p.plan === 'dono' || p.plan === 'socio' || p.kick || (p.plan === 'fundador' && !p.until))) return false;
  const pago = +venda.pago || now;
  let until = null;
  if (venda.plan !== 'fundador') {
    const mesma = p && p.src === 'cakto' && String(p.ord) === String(venda.id);
    if (mesma && +p.until > now) return true;  // esse pedido já foi liberado: não soma de novo
    const atual = p && !mesma && (p.tier || 'premium') === 'premium' && p.plan !== 'teste' && p.until ? +p.until : 0;
    until = Math.max(atual, pago) + venda.dias * 864e5;
    if (until <= now) return false;  // venda antiga já vencida
  }
  await db.doc('premium/' + uid).set({ tier: 'premium', plan: venda.plan, until, name: String(venda.name || (p && p.name) || '').slice(0, 40), t: now, src: 'cakto', ord: String(venda.id) });
  return true;
}
async function caktoSync(deps) {
  const { db } = deps;
  const now = deps.now || Date.now();
  const f = deps.fetch || fetch;
  const cs = await db.doc('dono/cakto').get();
  const cfg = (cs.exists && cs.data()) || {};
  try {
    const st = await db.doc('dono/caktost').get();
    if (cfg.id && cfg.sec && !st.exists) await db.doc('dono/caktost').set({ id: 'ok', t: now });
    if (!(cfg.id && cfg.sec) && st.exists) await db.doc('dono/caktost').delete();
  } catch (e) { /* segue */ }
  if (!cfg.id || !cfg.sec) return null;
  const mr = await db.doc('meta/cakto').get();
  const M = (mr.exists && mr.data()) || {};
  const primeira = typeof M.cur !== 'number';
  const out = { t: now, n: 0, novas: 0, err: '' };
  const avisos = [];
  try {
    const tk = await ckToken(deps, cfg, now);
    const desde = primeira ? now - 30 * 864e5 : M.cur - 15 * 60000;
    let campo = 'updatedAt__gte';
    let url = CK_API + 'orders/?status=paid,refunded,chargedback&' + campo + '=' + encodeURIComponent(new Date(desde).toISOString()) + '&ordering=paidAt&limit=50';
    const pedidos = [];
    for (let pg = 0; url && pg < 10; pg++) {
      let r = await f(url, { headers: { Authorization: 'Bearer ' + tk } });
      if (r.status === 400 && pg === 0 && campo === 'updatedAt__gte') {
        campo = 'paidAt__gte'; url = url.replace('updatedAt__gte', 'paidAt__gte');
        r = await f(url, { headers: { Authorization: 'Bearer ' + tk } });
      }
      if (r.status === 401 || r.status === 403) { try { await db.doc('dono/caktotk').delete(); } catch (e) { /* ok */ } throw ckErr('pedidos ' + r.status, 'chave inválida'); }
      if (!r.ok) throw ckErr('pedidos ' + r.status, 'Cakto respondeu ' + r.status);
      const k = await r.json();
      pedidos.push(...((k && k.results) || []));
      url = (k && k.next) || null;
    }
    for (const o of pedidos) {
      const id = String(o.id || o.refId || '');
      if (!id) continue;
      const st = String(o.status || '');
      const ref = db.doc('pagos/' + id);
      const ant = await ref.get();
      const A = (ant.exists && ant.data()) || null;
      if (A && A.st === st && (A.uid || st !== 'paid')) continue;  // já tratado
      const [plan, dias] = planoDaVenda(o);
      const email = emOf(o.customer && o.customer.email);
      const name = String((o.customer && o.customer.name) || '').slice(0, 40);
      const pago = Date.parse(o.paidAt || o.createdAt || '') || now;
      const uid = (A && A.uid) || await uidDoEmail(deps, email);
      let ok = false;
      if (st === 'paid' && uid) ok = await liberarCompra(deps, uid, { id, plan, dias, pago, name }, now);
      if (st !== 'paid' && uid) {
        const ps = await db.doc('premium/' + uid).get();
        const p = (ps.exists && ps.data()) || null;
        if (p && p.src === 'cakto' && String(p.ord) === id) await db.doc('premium/' + uid).set({ until: now, t: now }, { merge: true });
      }
      await ref.set({ st, email, name, plan, dias, uid: uid || null, ok, pago, amt: String(o.amount || ''), t: now });
      if (!A) out.novas++;
      if (ok) {
        out.n++;
        try { await enviar(deps, uid, await tokensDe(db, uid), '⭐ Seu Premium foi liberado!', 'Obrigado pela compra! Tudo do MAXWS está liberado. Bora evoluir 💜', 'maxws-premium'); } catch (e) { /* ok */ }
      }
      if (!primeira) {
        if (st === 'paid' && !A) avisos.push(ok ? 'Venda nova: ' + (name || email) + ' · Premium ' + (plan === 'fundador' ? 'vitalício' : plan) + ' ✅' : (name || email) + ' pagou, mas não tem conta com ' + email);
        if (st !== 'paid' && (!A || A.st !== st)) avisos.push((st === 'refunded' ? 'Reembolso: ' : 'Contestação: ') + (name || email));
      }
    }
    // quem pagou antes de criar a conta: tenta de novo a cada rodada
    const pq = await db.collection('pagos').where('uid', '==', null).limit(20).get();
    for (const d of pq.docs) {
      const x = d.data() || {};
      if (x.st !== 'paid' || now - (+x.pago || 0) > 40 * 864e5) continue;
      const uid = await uidDoEmail(deps, x.email);
      if (!uid) continue;
      const ok = await liberarCompra(deps, uid, { id: d.id, plan: x.plan || 'mensal', dias: +x.dias || 30, pago: +x.pago || now, name: x.name }, now);
      await db.doc('pagos/' + d.id).set({ uid, ok, t: now }, { merge: true });
      if (ok) {
        out.n++;
        avisos.push((x.name || x.email) + ' criou a conta: Premium liberado ✅');
        try { await enviar(deps, uid, await tokensDe(db, uid), '⭐ Seu Premium foi liberado!', 'Obrigado pela compra! Tudo do MAXWS está liberado. Bora evoluir 💜', 'maxws-premium'); } catch (e) { /* ok */ }
      }
    }
    if (primeira) avisos.push('Liberação automática ligada' + (out.n ? ': ' + out.n + ' liberado' + (out.n === 1 ? '' : 's') : ''));
    out.cur = now;
  } catch (e) {
    out.err = (e && e.ck) || 'sem conexão com a Cakto';
    out.cur = typeof M.cur === 'number' ? M.cur : undefined;
    console.log('MAXWS: Cakto', out.err, e && e.message);
  }
  if (avisos.length) {
    try {
      const title = avisos.length === 1 ? '💰 ' + avisos[0] : '💰 ' + avisos.length + ' novidades nas vendas';
      for (const dono of await donosIds(db)) {
        try { await enviar(deps, dono, await tokensDe(db, dono), title.slice(0, 80), (avisos.length === 1 ? 'Toque para ver no painel do dono.' : avisos.slice(0, 3).join(' · ')).slice(0, 180), 'maxws-vendas'); } catch (e) { /* segue */ }
      }
    } catch (e) { console.log('falha aviso vendas', e && e.message); }
  }
  const salvar = Object.assign({}, out);
  if (salvar.cur === undefined) delete salvar.cur;
  await db.doc('meta/cakto').set(salvar, { merge: true });
  console.log(`MAXWS: Cakto ${out.err ? 'erro: ' + out.err : 'ok'} · vendas novas ${out.novas} · liberados ${out.n}`);
  return out;
}

// ---------- v41: 🗑️ a própria pessoa pediu para excluir a conta (Configurações → Privacidade) ----------
async function limparConta(deps, id) {
  const { db, auth } = deps;
  if (auth) { try { await auth.deleteUser(id); } catch (e) { if (!/user-not-found/.test(String(e && e.code))) console.log('falha ao apagar login', e && e.code); } }
  for (const p of ['users/' + id + '/x/foto', 'users/' + id, 'rank/' + id, 'push/' + id, 'signups/' + id, 'refs/' + id, 'opinioes/' + id, 'resumo/' + id, 'fotoAviso/' + id, 'liga/' + id, 'zap/' + id]) { try { await db.doc(p).delete(); } catch (e) { /* segue */ } }
  try { const ms = await db.collection('dm/' + id + '/m').get(); for (const m of ms.docs) await db.doc('dm/' + id + '/m/' + m.id).delete(); await db.doc('dm/' + id).delete(); } catch (e) { /* segue */ }  // v81
  await tiraParcerias(db, id);
  try {
    const cs = await db.collection('clas').where('m', 'array-contains', id).get();
    for (const c of cs.docs) {
      const C = c.data() || {}, m = (C.m || []).filter(x => x !== id), nm = Object.assign({}, C.nm);
      delete nm[id];
      if (!m.length) await db.doc('clas/' + c.id).delete();
      else await db.doc('clas/' + c.id).update({ m, nm, dono: C.dono === id ? m[0] : C.dono });
    }
  } catch (e) { console.log('falha ao tirar do clã', e && e.message); }
  try { const os = await db.collection('ofp').where('uid', '==', id).get(); for (const o of os.docs) await db.doc('ofp/' + o.id).delete(); } catch (e) { /* segue */ }
}
async function exclusoes(deps) {
  const { db } = deps;
  let n = 0;
  try {
    const q = await db.collection('exclusoes').limit(20).get();
    for (const d of q.docs) {
      const id = d.id;
      const ps = await db.doc('premium/' + id).get();
      const p = (ps.exists && ps.data()) || null;
      if (p && (p.plan === 'dono' || p.plan === 'socio')) { await db.doc('exclusoes/' + id).delete(); continue; }  // conta de dono não se exclui por aqui
      await limparConta(deps, id);
      if (p && !p.kick) { try { await db.doc('premium/' + id).delete(); } catch (e) { /* segue */ } }  // expulso continua bloqueado
      await db.doc('exclusoes/' + id).delete();
      n++;
    }
  } catch (e) { console.log('falha nas exclusões', e && e.message); }
  if (n) console.log('MAXWS: contas excluídas a pedido', n);
  return n;
}

// ---------- v41: ⏳ aviso um dia antes do fim do teste grátis ----------
async function fimTeste(deps) {
  const { db } = deps;
  const now = deps.now || Date.now();
  let n = 0;
  try {
    const q = await db.collection('premium').where('until', '>', now + 12 * 3600000).where('until', '<=', now + 36 * 3600000).get();
    for (const d of q.docs) {
      const p = d.data() || {};
      if (p.plan !== 'teste' || p.av1) continue;
      await db.doc('premium/' + d.id).set({ av1: true }, { merge: true });  // marca antes: nunca manda 2 vezes
      try {
        n += await enviar(deps, d.id, await tokensDe(db, d.id), '⏳ Seu Premium grátis acaba amanhã',
          'Continue com tudo liberado no MAXWS e não perca seu ritmo. Toque para ver os planos ⭐', 'maxws-fimteste');
      } catch (e) { console.log('falha aviso fim do teste', e && e.message); }
    }
  } catch (e) { console.log('falha no fim do teste', e && e.message); }
  if (n) console.log('MAXWS: aviso de fim do teste para', n);
  return n;
}

// ---------- v42: ⏳ avisos do fim do Premium pago (3 dias antes, 1 dia antes e quando acaba) ----------
// Cada aviso sai uma vez só para cada data de fim (campos aw3, aw1 e awx guardam a data avisada).
// Quando a pessoa renova, a data de fim muda e os avisos voltam a valer para o novo período.
async function fimPremium(deps) {
  const { db } = deps;
  const now = deps.now || Date.now();
  const H = 3600000;
  let n = 0;
  try {
    const q = await db.collection('premium').where('until', '>', now - 48 * H).where('until', '<=', now + 84 * H).get();
    for (const d of q.docs) {
      const p = d.data() || {};
      if (p.plan !== 'mensal' && p.plan !== 'anual') continue;  // teste, vitalício, dono e sócio ficam de fora
      if ((p.tier || 'premium') !== 'premium' || p.kick) continue;
      const u = +p.until;
      const falta = u - now;
      let k = '', title = '', body = '';
      if (falta > 60 * H) {
        if (p.aw3 === u) continue;
        k = 'aw3'; title = '⏳ Seu Premium acaba em 3 dias';
        body = 'Renove agora e continue com tudo liberado no MAXWS. Os dias que faltam são somados ⭐';
      } else if (falta > 12 * H && falta <= 36 * H) {
        if (p.aw1 === u) continue;
        k = 'aw1'; title = '⏳ Seu Premium acaba amanhã';
        body = 'Renove para não perder seus recursos Premium. Toque para renovar ⭐';
      } else if (falta <= 0) {
        if (p.awx === u) continue;
        k = 'awx'; title = 'Seu Premium acabou 😢';
        body = 'Sua conta voltou para o plano Básico. Renove e libere tudo de novo no MAXWS ⭐';
      } else continue;
      await db.doc('premium/' + d.id).set({ [k]: u }, { merge: true });  // marca antes: nunca manda 2 vezes
      try {
        n += await enviar(deps, d.id, await tokensDe(db, d.id), title, body, 'maxws-fimprem');
      } catch (e) { console.log('falha aviso fim do Premium', e && e.message); }
    }
  } catch (e) { console.log('falha no fim do Premium', e && e.message); }
  if (n) console.log('MAXWS: avisos de fim do Premium', n);
  return n;
}

// expulsar: apaga o login e os dados da pessoa que o dono expulsou (o bloqueio fica guardado)
async function expulsoes(deps) {
  const { db, auth } = deps;
  let n = 0;
  try {
    const q = await db.collection('expulsos').limit(20).get();
    for (const d of q.docs) {
      const id = d.id;
      if (auth) { try { await auth.deleteUser(id); } catch (e) { if (!/user-not-found/.test(String(e && e.code))) console.log('falha ao apagar login', e && e.code); } }
      for (const p of ['users/' + id + '/x/foto', 'users/' + id, 'rank/' + id, 'push/' + id, 'signups/' + id, 'refs/' + id, 'resumo/' + id, 'fotoAviso/' + id, 'liga/' + id, 'zap/' + id]) { try { await db.doc(p).delete(); } catch (e) { } }
      await tiraParcerias(db, id);
      try {
        const cs = await db.collection('clas').where('m', 'array-contains', id).get();
        for (const c of cs.docs) {
          const C = c.data() || {}, m = (C.m || []).filter(x => x !== id), nm = Object.assign({}, C.nm);
          delete nm[id];
          if (!m.length) await db.doc('clas/' + c.id).delete();
          else await db.doc('clas/' + c.id).update({ m, nm, dono: C.dono === id ? m[0] : C.dono });
        }
      } catch (e) { console.log('falha ao tirar do clã', e && e.message); }
      try { const os = await db.collection('ofp').where('uid', '==', id).get(); for (const o of os.docs) await db.doc('ofp/' + o.id).delete(); } catch (e) { }
      await db.doc('expulsos/' + id).delete();
      n++;
    }
  } catch (e) { console.log('falha nas expulsões', e && e.message); }
  if (n) console.log('MAXWS: contas expulsas', n);
  return n;
}

// ---------- v50: 🏆 ligas semanais ----------
// Toda segunda (horário de Brasília) fecha a semana: em cada grupo os 5 primeiros com XP sobem de liga,
// os 5 últimos (e quem não fez XP) descem. Depois monta os grupos novos (até 30 pessoas) só com quem
// marcou hábito nos últimos 14 dias. Durante a semana, de hora em hora, coloca quem começou a marcar (lendo só quem mexeu no app).
const LIGAS = 5, LG_MAX = 30;
const diasDepois = (dia, n) => diasAntes(dia, -n);
function segundaSP(now) { const L = horaLocal('America/Sao_Paulo', now); return diasAntes(L.dia, (L.dow + 6) % 7); }
function xpSemana(days, s) { let x = 0; for (let i = 0; i < 7; i++) x += +((days || {})[diasDepois(s, i)] || 0); return x; }
function hashTxt(t) { let h = 0; for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) | 0; return h; }
async function ligas(deps, meta) {
  const { db } = deps;
  const now = deps.now || Date.now();
  meta = meta || {};
  const s = segundaSP(now);
  const virada = meta.lgs !== s;
  if (!virada && typeof meta.lgh === 'number' && now - meta.lgh < 60 * 60000) return { fechou: 0, grupos: 0, novos: 0 };
  await db.doc('meta/avisos').set({ lgs: s, lgh: now }, { merge: true });
  const out = { fechou: 0, grupos: 0, novos: 0 };
  try {
    let hid = [];
    try { const c = await db.doc('config/premio').get(); hid = ((c.exists && c.data()) || {}).hid || []; } catch (e) { /* segue */ }
    const rk = {}, lg = {}, mudou = new Set();
    if (virada) {
      (await db.collection('rank').get()).docs.forEach(d => { if (!hid.includes(d.id)) rk[d.id] = d.data() || {}; });
      (await db.collection('liga').get()).docs.forEach(d => { lg[d.id] = d.data() || {}; });
    } else {
      // durante a semana só olha quem mexeu no app desde a última procura
      const desde = (typeof meta.lgh === 'number' ? meta.lgh : now - 60 * 60000) - 10 * 60000;
      for (const d of (await db.collection('rank').where('u', '>', desde).get()).docs) {
        if (hid.includes(d.id)) continue;
        rk[d.id] = d.data() || {};
        const l = await db.doc('liga/' + d.id).get();
        if (l.exists) lg[d.id] = l.data() || {};
      }
    }
    const nome = id => String((rk[id] || {}).name || 'Alguém').slice(0, 40);
    if (virada) {
      // 1) fecha a semana anterior
      if (meta.lgs) {
        const gs = (await db.collection('ligas').where('s', '==', meta.lgs).get()).docs;
        for (const g of gs) {
          const G = g.data() || {}, lv = +G.lv || 0;
          if (G.s !== meta.lgs) continue;
          const L = (G.m || []).filter(id => rk[id]).map(id => ({ id, x: xpSemana(rk[id].days, meta.lgs) })).sort((a, b) => b.x - a.x);
          const n = L.length, k = Math.min(5, Math.floor(n / 3));
          L.forEach((e, i) => {
            let sub = 0;
            if (i < k && e.x > 0) sub = lv < LIGAS - 1 ? 1 : 0;
            else if ((i >= n - k || e.x === 0) && lv > 0) sub = -1;
            lg[e.id] = Object.assign({}, lg[e.id], { lv: lv + sub, res: { s: meta.lgs, pos: i + 1, n, sub, lv, x: e.x } });
            mudou.add(e.id);
            out.fechou++;
          });
        }
      }
      // 2) grupos da semana nova
      const hoje = horaLocal('America/Sao_Paulo', now).dia;
      const ativos = Object.keys(rk).filter(id => { for (let i = 0; i < 14; i++) if (+((rk[id].days || {})[diasAntes(hoje, i)] || 0) > 0) return true; return false; });
      for (let lv = 0; lv < LIGAS; lv++) {
        const ids = ativos.filter(id => (+(lg[id] || {}).lv || 0) === lv).sort((a, b) => hashTxt(a + s) - hashTxt(b + s));
        if (!ids.length) continue;
        const ng = Math.ceil(ids.length / LG_MAX);
        for (let gi = 0; gi < ng; gi++) {
          const m = ids.filter((_, i) => i % ng === gi), nm = {};
          m.forEach(id => { nm[id] = nome(id); });
          const gid = s + '_' + lv + '_' + gi;
          await db.doc('ligas/' + gid).set({ s, lv, m, nm, t: now });
          m.forEach(id => { lg[id] = Object.assign({}, lg[id], { lv, g: gid, s }); mudou.add(id); });
          out.grupos++;
        }
      }
    } else {
      // 3) durante a semana: entra quem começou a marcar hábito e ainda não tem grupo
      const novos = Object.keys(rk).filter(id => (lg[id] || {}).s !== s && xpSemana(rk[id].days, s) > 0);
      if (novos.length) {
        const gs = (await db.collection('ligas').where('s', '==', s).get()).docs.map(d => Object.assign({ id: d.id }, d.data())).filter(g => g.s === s);
        for (const id of novos) {
          const lv = +(lg[id] || {}).lv || 0;
          const doLv = gs.filter(g => (+g.lv || 0) === lv);
          let g = doLv.filter(x => (x.m || []).length < LG_MAX).sort((a, b) => (a.m || []).length - (b.m || []).length)[0];
          if (g) {
            g.m = (g.m || []).concat(id); g.nm = Object.assign({}, g.nm, { [id]: nome(id) });
            await db.doc('ligas/' + g.id).set({ m: g.m, nm: g.nm }, { merge: true });
          } else {
            let gi = doLv.length; while (gs.some(x => x.id === s + '_' + lv + '_' + gi)) gi++;
            g = { id: s + '_' + lv + '_' + gi, s, lv, m: [id], nm: { [id]: nome(id) }, t: now };
            await db.doc('ligas/' + g.id).set({ s, lv, m: g.m, nm: g.nm, t: now });
            gs.push(g);
          }
          lg[id] = Object.assign({}, lg[id], { lv, g: g.id, s }); mudou.add(id);
          out.novos++;
        }
      }
    }
    for (const id of mudou) await db.doc('liga/' + id).set(lg[id]);
  } catch (e) { console.log('falha nas ligas', e && e.message); }
  if (out.fechou || out.grupos || out.novos) console.log('MAXWS: ligas', JSON.stringify(out));
  return out;
}

// ---------- v48: 📷 aviso para colocar a foto de perfil ----------
// Uma vez só por pessoa: conta com 2 dias ou mais e sem foto, entre 12h e 14h no horário dela.
async function fotoAviso(deps, meta) {
  const { db } = deps;
  const now = deps.now || Date.now();
  meta = meta || {};
  const sp = horaLocal('America/Sao_Paulo', now);
  if (sp.h < 11 || sp.h >= 16) return 0;
  if (typeof meta.fat === 'number' && now - meta.fat < 30 * 60000) return 0;
  await db.doc('meta/avisos').set({ fat: now }, { merge: true });
  let n = 0;
  try {
    const ps = await db.collection('push').get();
    for (const d of ps.docs) {
      const p = d.data() || {}, uid = d.id, tokens = (p.tk || []).filter(Boolean);
      if (!tokens.length) continue;
      const L = horaLocal(p.tz, now);
      if (L.h < 12 || L.h >= 14) continue;
      try {
        const fr = db.doc('fotoAviso/' + uid);
        if ((await fr.get()).exists) continue;
        const rk = await db.doc('rank/' + uid).get();
        if (rk.exists && (rk.data() || {}).ft) { await fr.set({ st: 'tem', t: now }); continue; }
        const us = await db.doc('users/' + uid).get();
        if (!us.exists) continue;
        const S = us.data() || {};
        if (S.ft) { await fr.set({ st: 'tem', t: now }); continue; }
        const acc = +S.acc || 0;
        if (!acc || now - acc < 2 * 864e5) continue;
        await fr.set({ st: 'env', t: now });  // marca antes: nunca manda 2 vezes
        const nome = String(S.name || '').trim().split(' ')[0].slice(0, 20);
        n += await enviar(deps, uid, tokens, '📷 ' + (nome ? nome + ', coloque' : 'Coloque') + ' sua foto no MAXWS',
          'Com foto, seus amigos te reconhecem no ranking e no parceiro de disciplina. Leva 10 segundos!', 'maxws-foto', URL + '?foto=perfil');
      } catch (e) { console.log('falha no aviso da foto', e && e.message); }
    }
  } catch (e) { console.log('falha no aviso da foto', e && e.message); }
  if (n) console.log('MAXWS: avisos da foto de perfil', n);
  return n;
}

// ---------- v47: 🤝 parceiro de disciplina ----------
// Avisa quem convidou quando o amigo aceita e manda as cutucadas (uma por dia de cada um).
async function tiraParcerias(db, id) {
  for (const campo of ['a', 'b']) {
    try { const q = await db.collection('parcs').where(campo, '==', id).get(); for (const d of q.docs) await db.doc('parcs/' + d.id).delete(); } catch (e) { /* segue */ }
  }
}
async function parcerias(deps) {
  const { db } = deps;
  const now = deps.now || Date.now();
  let n = 0;
  try {
    const q = await db.collection('parcs').where('st', '==', 'on').where('av', '==', false).get();
    for (const d of q.docs) {
      const p = d.data() || {};
      if (p.st !== 'on' || p.av !== false || !p.a || !p.b) continue;
      await db.doc('parcs/' + d.id).set({ av: true }, { merge: true });  // marca antes: nunca manda 2 vezes
      const nome = String(p.bn || 'Seu amigo').trim().split(' ')[0].slice(0, 20) || 'Seu amigo';
      try {
        n += await enviar(deps, p.a, await tokensDe(db, p.a), '🤝 ' + nome + ' aceitou ser seu parceiro de disciplina!',
          'Agora vocês veem o progresso um do outro. Bora manter a dupla em dia 🔥', 'maxws-parc');
      } catch (e) { console.log('falha aviso parceria', e && e.message); }
    }
  } catch (e) { console.log('falha nas parcerias', e && e.message); }
  try {
    const q = await db.collection('cutucar').where('ok', '==', false).get();
    for (const d of q.docs) {
      const c = d.data() || {};
      if (c.ok !== false) continue;
      if (+c.t < now - 2 * 864e5) { await db.doc('cutucar/' + d.id).set({ ok: true, s: 0 }, { merge: true }); continue; }  // velha demais
      await db.doc('cutucar/' + d.id).set({ ok: true, s: now }, { merge: true });
      const ps = await db.doc('parcs/' + c.pid).get();
      const p = (ps.exists && ps.data()) || {};
      const juntos = p.st === 'on' && ((p.a === c.de && p.b === c.para) || (p.b === c.de && p.a === c.para));
      if (!juntos) continue;
      const nome = String(c.n || 'Seu parceiro').trim().split(' ')[0].slice(0, 20) || 'Seu parceiro';
      try {
        n += await enviar(deps, c.para, await tokensDe(db, c.para), '👊 ' + nome + ' te cutucou!',
          'Seu parceiro de disciplina está esperando. Bora marcar seus hábitos hoje 💪', 'maxws-cutucar');
      } catch (e) { console.log('falha na cutucada', e && e.message); }
    }
  } catch (e) { console.log('falha nas cutucadas', e && e.message); }
  // limpeza: cutucadas com mais de 3 dias
  try {
    const q = await db.collection('cutucar').where('t', '<', now - 3 * 864e5).limit(200).get();
    for (const d of q.docs) if (+((d.data() || {}).t) < now - 3 * 864e5) await db.doc('cutucar/' + d.id).delete();
  } catch (e) { /* segue */ }
  if (n) console.log('MAXWS: avisos de parceria e cutucadas', n);
  return n;
}

// ---------- v46: 📊 resumo da semana (domingo, 19h às 23h no horário da pessoa) ----------
// Sai uma vez por semana para quem marcou hábito em pelo menos 1 dos últimos 7 dias.
// O toque abre o app com ?card=semana, que mostra o card animado pronto para os Stories.
function horaLocal(tz, t) {
  const f = z => {
    const p = {};
    new Intl.DateTimeFormat('en-GB', { timeZone: z, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' })
      .formatToParts(new Date(t)).forEach(x => { p[x.type] = x.value; });
    const dia = `${p.year}-${p.month}-${p.day}`;
    return { dia, h: +p.hour % 24, dow: new Date(dia + 'T12:00:00Z').getUTCDay() };
  };
  try { return f(tz || 'America/Sao_Paulo'); } catch (e) { return f('America/Sao_Paulo'); }
}
function diasAntes(dia, n) {
  const d = new Date(dia + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
}
async function resumoSemana(deps, meta) {
  const { db } = deps;
  const now = deps.now || Date.now();
  meta = meta || {};
  // só procura no domingo à noite (horário de Brasília, com folga para outros fusos) e no máximo a cada 20 minutos
  const sp = horaLocal('America/Sao_Paulo', now);
  const janela = (sp.dow === 0 && sp.h >= 17) || (sp.dow === 1 && sp.h < 2);
  if (!janela) return 0;
  if (typeof meta.rst === 'number' && now - meta.rst < 20 * 60000) return 0;
  await db.doc('meta/avisos').set({ rst: now }, { merge: true });
  let n = 0;
  try {
    const ps = await db.collection('push').get();
    for (const d of ps.docs) {
      const p = d.data() || {}, uid = d.id, tokens = (p.tk || []).filter(Boolean);
      if (!tokens.length) continue;
      const L = horaLocal(p.tz, now);
      if (L.dow !== 0 || L.h < 19 || L.h >= 23) continue;
      try {
        const rf = db.doc('resumo/' + uid), rs = await rf.get();
        if (rs.exists && (rs.data() || {}).w === L.dia) continue;
        await rf.set({ w: L.dia, t: now });  // marca antes: nunca manda 2 vezes na mesma semana
        const us = await db.doc('users/' + uid).get();
        if (!us.exists) continue;
        const S = us.data() || {}, logs = S.logs || {};
        let at = 0;
        for (let i = 0; i < 7; i++) if (((logs[diasAntes(L.dia, i)]) || []).length) at++;
        if (!at) continue;
        const nome = String(S.name || '').trim().split(' ')[0].slice(0, 20);
        const title = '📊 ' + (nome ? nome + ', sua' : 'Sua') + ' semana no MAXWS está pronta!';
        const body = (at === 7 ? 'Você marcou hábitos nos 7 dias da semana 🔥 ' : `Você marcou hábitos em ${at} de 7 dias${at >= 5 ? ' 🔥' : ''}. `) +
          'Toque para ver seu card animado e postar nos Stories.';
        n += await enviar(deps, uid, tokens, title, body, 'maxws-resumo', URL + '?card=semana');
      } catch (e) { console.log('falha no resumo da semana para', uid, e && e.message); }
    }
  } catch (e) { console.log('falha no resumo da semana', e && e.message); }
  if (n) console.log('MAXWS: resumos da semana enviados', n);
  return n;
}

// ---------- v53: 😴 dia de descanso, 🧾 contas/assinaturas/cobranças e 🌙 hora de dormir ----------
// v83: hábitos de ontem que ficaram sem marcar (no Modo Dark, em dia congelado ou se a pessoa já respondeu, nada)
function ontemPend(S, hoje) {
  const y = diasAntes(hoje, 1);
  if ((S.dark || {}).st === 'on' || (S.frz || []).includes(y) || (S.onv && S.onv >= y)) return [];
  if (+S.acc && +S.acc > Date.parse(y + 'T23:59:59-03:00')) return [];
  const dow = new Date(y + 'T12:00:00Z').getUTCDay();
  if (descHoje(S, y, dow)) return [];
  const feitos = (S.logs || {})[y] || [];
  return (Array.isArray(S.habits) ? S.habits : []).filter(h => h && (!h.c || h.c <= y) && (!Array.isArray(h.d) || !h.d.length || h.d.length >= 7 || h.d.includes(dow)) && !feitos.includes(h.id));
}
function ontemMsg(S, L) {
  const nome = primeiroNome(S.name), nm = L.slice(0, 2).map(h => String(h.n || 'hábito').slice(0, 30)).join(' e ') + (L.length > 2 ? ' e mais ' + (L.length - 2) : '');
  return { title: '☀️ Bom dia' + (nome ? ', ' + nome : '') + '!', body: `Ontem ${L.length === 1 ? 'ficou sem marcar' : 'ficaram sem marcar'}: ${nm}. Se você fez, toque e marque.` };
}
function descHoje(S, hoje, dow) {
  if ((S.dark || {}).st === 'on') return false;  // no Modo Dark não tem descanso
  let r = null;
  for (const e of (Array.isArray(S.desc) ? S.desc : [])) if (e && e.ini <= hoje) r = e;
  return !!r && typeof r.d === 'number' && r.d === dow;
}
const moedaBR = v => 'R$ ' + (Math.round((+v || 0) * 100) / 100).toFixed(2).replace('.', ',');
function vencDe(dia, ym) {
  const [y, m] = ym.split('-').map(Number);
  const dim = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return ym + '-' + String(Math.min(+dia || 1, dim)).padStart(2, '0');
}
function avisoFin(S, hoje) {
  const am = diasAntes(hoje, -1), L = [], txt = (x, n) => String(x || '').slice(0, n);
  for (const b of (Array.isArray(S.bills) ? S.bills : [])) {
    for (const [dia, quando] of [[hoje, 'hoje'], [am, 'amanhã']]) {
      const ym = dia.slice(0, 7);
      if (vencDe(b.dia, ym) === dia && !((b.pg || {})[ym])) L.push(`${txt(b.e, 4) || '🧾'} ${txt(b.n, 30) || 'Conta'} vence ${quando} (${moedaBR(b.v)})`);
    }
  }
  for (const rd of (Array.isArray(S.rend) ? S.rend : [])) {
    if (rd && rendaData(rd, hoje.slice(0, 7)) === hoje) L.push(`${txt(rd.e, 4) || '💼'} Hoje é dia de pagamento: ${txt(rd.n, 30) || 'Salário'} 🎉`);
  }
  for (const s of (Array.isArray(S.subs) ? S.subs : [])) {
    if (vencDe(s.dia, am.slice(0, 7)) === am && !((s.pg || {})[am.slice(0, 7)])) L.push(`${txt(s.e, 4) || '📺'} ${txt(s.n, 30) || 'Assinatura'} renova amanhã (${moedaBR(s.v)})`);
  }
  for (const x of (Array.isArray(S.deb) ? S.deb : [])) {
    if (x.ok || !x.ate) continue;
    if (x.q === 'me' && x.ate === hoje) L.push(`🤝 Dia de cobrar ${txt(x.n, 20)} (${moedaBR(x.v)})`);
    if (x.q === 'eu' && (x.ate === hoje || x.ate === am)) L.push(`🤝 Pagar ${txt(x.n, 20)} ${x.ate === hoje ? 'hoje' : 'amanhã'} (${moedaBR(x.v)})`);
  }
  if (!L.length) return null;
  if (L.length === 1) return { title: L[0], body: 'Toque para ver nas Finanças do MAXWS.' };
  return { title: '🧾 ' + L.length + ' lembretes de dinheiro hoje', body: L.slice(0, 3).join(' · ') + (L.length > 3 ? ' · e mais ' + (L.length - 3) : '') };
}

// ---------- v54: 💼 dia do pagamento e 💸 lembrete da noite ----------
// t 'u' = N-ésimo dia útil (segunda a sexta, sem feriados); senão, dia fixo do mês
function rendaData(rd, ym) {
  if (rd.t !== 'u') return vencDe(rd.dia, ym);
  const [y, m] = ym.split('-').map(Number), dim = new Date(Date.UTC(y, m, 0)).getUTCDate();
  let n = 0, last = '';
  for (let d = 1; d <= dim; d++) {
    const w = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    if (w === 0 || w === 6) continue;
    n++; last = ym + '-' + String(d).padStart(2, '0');
    if (n >= +rd.dia) return last;
  }
  return last;
}
function gastoNoite(S, hoje) {
  const g = S.gn || {};
  const on = typeof g.on === 'boolean' ? g.on : (Array.isArray(S.fin) && S.fin.length > 0);
  if (!on) return null;
  const n = (Array.isArray(S.fin) ? S.fin : []).filter(x => x && x.t === 'd' && x.d === hoje).length;
  return {
    title: '💸 Quanto você gastou hoje?',
    body: n ? `Você anotou ${n} ${n === 1 ? 'gasto' : 'gastos'} hoje. Faltou alguma coisa? Toque e confira.` : 'Ainda não tem nenhum gasto anotado hoje. Toque e anote em 5 segundos 😉'
  };
}

// ---------- v55: hábito recomendado nos lembretes (qual fazer agora) ----------
function recomenda(pend, n) {
  if (!pend.length) return '';
  const h = pend[Math.abs(+n || 0) % pend.length];
  return (h.e ? h.e + ' ' : '') + String(h.n || 'seu hábito').slice(0, 40);
}
function lembreteHabito(id, S, pend, feitosN, total, n) {
  if (!pend.length) return null;
  const nome = primeiroNome(S.name), hb = recomenda(pend, n), k = pend.length;
  if (id === '_n1') return { title: '💪 Bora de ' + hb + '?', body: (k === 1 ? 'É o último hábito de hoje. ' : `Faltam ${k} hábitos hoje. `) + 'Começa por esse e o resto fica mais fácil.' };
  if (id === '_n2') return { title: '⚡ ' + (nome ? nome + ', a' : 'A') + 'inda dá pra fazer ' + hb, body: `Você já fez ${feitosN} de ${total} hoje. Mais um e sua sequência 🔥 agradece.` };
  return { title: '⏰ Que tal ' + hb + ' agora?', body: (k === 1 ? 'Só falta esse hoje. ' : `Faltam ${k} hábitos. `) + 'Um de cada vez 💜' };
}

// ---------- v81: 💬 mensagens no privado (só o dono principal e a pessoa) ----------
// boas-vindas para quem cria a conta, pergunta depois de 3 dias e aviso no celular de mensagem nova
const DM_NOME = 'Diego · MAXWS';
const DM_BV = 'Oi, {nome}! Seja bem-vindo(a) ao MAXWS. Aqui é o Diego, quem criou o app. Se tiver qualquer dúvida ou ideia, é só responder esta mensagem: eu leio todas pessoalmente.';
const DM_Q3 = 'Oi, {nome}! Já faz 3 dias que você está usando o MAXWS. O que está achando? Me conta o que está bom e o que eu posso melhorar.';
const DM_RODADA = 30;      // no máximo 30 de cada por rodada (a cada 5 minutos)
const DM_3D = 3 * 864e5;
function dmTexto(t, nome) {
  const n = emNome(nome);
  let s = String(t || '');
  if (!n) s = s.replace(/,\s*\{nome\}/g, '').replace(/\{nome\},?\s*/g, '');
  s = s.replace(/\{nome\}/g, n).replace(/\{premium\}/g, URL + '?acao=premium').trim();
  return (s.charAt(0).toUpperCase() + s.slice(1)).slice(0, 1000);
}
async function dmMandar(db, uid, x, texto, campo, now) {
  const r = db.doc('dm/' + uid), s = await r.get(), D = (s.exists && s.data()) || {};
  if (D[campo]) return 0;  // nunca manda a mesma automática 2 vezes
  const id = now.toString(36) + campo + String(uid).replace(/[^A-Za-z0-9]/g, '').slice(0, 8);
  await db.doc('dm/' + uid + '/m/' + id).set({ d: 1, t: texto, ts: now });
  await r.set({ n: String(x.name || '').slice(0, 40), av: String(x.av || '').slice(0, 32), lt: now, lx: texto.slice(0, 120), lw: 'd', pu: true, [campo]: now }, { merge: true });
  return 1;
}
async function mensagens(deps) {
  const { db } = deps;
  const now = deps.now || Date.now();
  const cr = db.doc('config/dm'), cs = await cr.get();
  let C = (cs.exists && cs.data()) || null;
  // primeira vez: liga as duas automáticas para quem criar a conta a partir de agora
  if (!C) { C = { nome: DM_NOME, bv: { on: true, tx: DM_BV, ini: now }, q3: { on: true, tx: DM_Q3, ini: now }, t: now }; await cr.set(C, { merge: true }); }
  const bv = C.bv || {}, q3 = C.q3 || {}, nomeDono = String(C.nome || DM_NOME).slice(0, 40);
  const mr = db.doc('meta/dm'), ms = await mr.get(), M = (ms.exists && ms.data()) || {};
  let n = 0, env = 0;
  const bvOn = !!bv.on && +bv.ini > 0, q3On = !!q3.on && +q3.ini > 0;
  // "até onde já viu" (t do último cadastro tratado); se o dono religar, começa de novo a partir de agora
  let cBv = Math.max(+M.bv || 0, (+bv.ini || 0) - 1), cQ3 = Math.max(+M.q3 || 0, (+q3.ini || 0) - 1);
  if (bvOn || q3On) {
    const de = Math.min(bvOn ? cBv : Infinity, q3On ? cQ3 : Infinity);
    const sg = await db.collection('signups').where('t', '>', de).get();
    const L = sg.docs.map(d => [d.id, d.data() || {}]).filter(([, x]) => (+x.t || 0) > de).sort((a, b) => (+a[1].t || 0) - (+b[1].t || 0));
    const donos = new Set(await donosIds(db));
    let fb = 0, fq = 0, paraBv = false, paraQ3 = false;
    for (const [id, x] of L) {
      const t = +x.t || 0;
      const vBv = bvOn && !paraBv && t > cBv, vQ3 = q3On && !paraQ3 && t > cQ3 && now - t >= DM_3D;
      if (q3On && t > cQ3 && now - t < DM_3D) paraQ3 = true;  // ainda não fez 3 dias: para aqui (os próximos são mais novos)
      if (!vBv && !vQ3) continue;
      let pula = donos.has(id);
      if (!pula) { const pr = await db.doc('premium/' + id).get(); pula = pr.exists && (pr.data() || {}).tier === 'bloq'; }
      if (vBv) {
        if (fb >= DM_RODADA) paraBv = true;
        else { if (!pula) { const k = await dmMandar(db, id, x, dmTexto(bv.tx || DM_BV, x.name), 'bv', now); fb += k; n += k; } cBv = t; }
      }
      if (vQ3) {
        if (fq >= DM_RODADA) paraQ3 = true;
        else { if (!pula) { const k = await dmMandar(db, id, x, dmTexto(q3.tx || DM_Q3, x.name), 'q3', now + 1); fq += k; n += k; } cQ3 = t; }
      }
    }
    if (cBv !== M.bv || cQ3 !== M.q3) await mr.set({ bv: cBv, q3: cQ3, t: now }, { merge: true });
  }
  // aviso no celular (o sino do app já mostra a conversa: aqui não entra na central)
  const so = Object.assign({}, deps, { semCaixa: true });
  const pu = await db.collection('dm').where('pu', '==', true).get();
  for (const d of pu.docs.slice(0, 60)) {
    const D = d.data() || {};
    await db.doc('dm/' + d.id).set({ pu: false }, { merge: true });  // marca antes: nunca avisa 2 vezes
    try {
      const tk = await tokensDe(db, d.id);
      if (tk.length) env += await enviar(so, d.id, tk, 'Nova mensagem de ' + nomeDono, String(D.lx || '').slice(0, 120), 'maxws-dm', URL + '?acao=dm');
    } catch (e) { console.log('falha no aviso de mensagem', e && e.message); }
  }
  const pd = await db.collection('dm').where('pd', '==', true).get();
  if (pd.docs.length) {
    let donos = [];
    try { const q = await db.collection('premium').where('plan', '==', 'dono').limit(3).get(); donos = q.docs.map(x => x.id); } catch (e) { /* segue */ }
    for (const d of pd.docs.slice(0, 60)) {
      const D = d.data() || {};
      await db.doc('dm/' + d.id).set({ pd: false }, { merge: true });
      for (const dono of donos) {
        try {
          const tk = await tokensDe(db, dono);
          if (tk.length) env += await enviar(so, dono, tk, 'Mensagem de ' + (emNome(D.n) || 'alguém') + ' no MAXWS', String(D.lx || '').slice(0, 120), 'maxws-dm-' + String(d.id).slice(0, 30), URL + '?acao=dmd');
        } catch (e) { console.log('falha no aviso de mensagem para o dono', e && e.message); }
      }
    }
  }
  if (n || env) console.log('MAXWS: mensagens automáticas', n, '· avisos de mensagem', env);
  return env;
}

async function run(deps) {
  const { db } = deps;
  const now = deps.now || Date.now();
  ERRS = {};
  // uma tarefa com erro não pode travar as notificações (antes, um erro em qualquer uma parava tudo)
  const seguro = async (nome, f) => {
    try { return (await f()) || 0; } catch (e) {
      console.log('falha em ' + nome + ':', e && e.message);
      ERRS['tarefa ' + nome] = (ERRS['tarefa ' + nome] || 0) + 1;
      return 0;
    }
  };
  const metaRef = db.doc('meta/avisos');
  const ms = await metaRef.get();
  const meta = (ms.exists && ms.data()) || {};
  const atual = Math.floor(now / STEP) * STEP;
  let ultimo = typeof meta.ate === 'number' ? meta.ate : atual - STEP;
  if (atual - ultimo > MAX_ATRASO) ultimo = atual - MAX_ATRASO;
  const slots = [];
  for (let t = ultimo + STEP; t <= atual; t += STEP) slots.push(slotOf(t));
  let enviados = 0, lidos = 0;

  // 1) lembretes dos hábitos e aviso das 20h
  if (slots.length) {
    const q = await db.collection('push').where('sl', 'array-contains-any', slots.slice(-30)).get();
    for (const d of q.docs) {
      const p = d.data() || {}, uid = d.id, tokens = (p.tk || []).filter(Boolean);
      const itens = (p.it || []).filter(x => slots.includes(x.s));
      if (!tokens.length || !itens.length) continue;
      const us = await db.doc('users/' + uid).get(); lidos++;
      if (!us.exists) continue;
      const S = us.data() || {}, hoje = diaLocal(p.tz, now), feitos = (S.logs || {})[hoje] || [], habs = S.habits || [];
      const dow = new Date(hoje + 'T12:00:00Z').getUTCDay();
      const naData = h => !Array.isArray(h.d) || !h.d.length || h.d.length >= 7 || h.d.includes(dow);
      const descanso = descHoje(S, hoje, dow);
      const ativos = descanso ? [] : habs.filter(h => (!h.c || h.c <= hoje) && naData(h));
      const pend = ativos.filter(h => !feitos.includes(h.id));
      for (const it of itens) {
        try {
          if (it.id === '_bd' || it.id === '_bt' || it.id === '_bn') {
            if (descanso && it.id === '_bt') continue;
            let m = descanso && it.id === '_bd'
              ? { title: '☀️ Bom dia' + (primeiroNome(S.name) ? ', ' + primeiroNome(S.name) : '') + '! Hoje é seu dia de descanso 😴', body: 'Sua sequência está protegida. Aproveite para recarregar as energias 💜' }
              : saudacao(it.id, S, hoje, ativos.length - pend.length, ativos.length, it.id === '_bd' ? recomenda(pend, it.s) : ''), lk;
            const on = it.id === '_bd' ? ontemPend(S, hoje) : [];  // v83: ficou hábito de ontem sem marcar?
            if (on.length) { m = { title: m.title, body: ontemMsg(S, on).body }; lk = URL + '?acao=ontem'; }  // mesmo título (bom dia ou descanso), corpo pede para marcar ontem
            enviados += await enviar(deps, uid, tokens, m.title, m.body, 'maxws' + it.id, lk);
          } else if (String(it.id).startsWith('_dk')) {
            const D = S.dark || {};
            if (D.st !== 'on' || !pend.length) continue;
            const n = pend.length;
            enviados += await enviar(deps, uid, tokens, '🖤 Você jurou. Levanta e cumpre.',
              (n === 1 ? 'Falta 1 hábito' : `Faltam ${n} hábitos`) + ` hoje. O toque de recolher é às ${D.rec || '23:00'}.`, 'maxws-dark');
          } else if (it.id === '_ina') {
            if (descanso) continue;
            let m = sumiu(S, hoje, p.tz, now), lk;
            if (!m && (S.cfg || {}).nudge !== false) { m = lembreteHabito('_ina', S, pend, ativos.length - pend.length, ativos.length, it.s); lk = URL + '?acao=rotina'; }
            if (m) enviados += await enviar(deps, uid, tokens, m.title, m.body, 'maxws-sumiu', lk);
          } else if (it.id === '_dia') {
            if (!pend.length) continue;
            const n = pend.length;
            enviados += await enviar(deps, uid, tokens, '🔥 Ainda dá tempo!', (n === 1 ? 'Falta 1 hábito' : `Faltam ${n} hábitos`) + ' hoje. Não quebre sua sequência!', 'maxws-dia', URL + '?acao=rotina');
          } else if (it.id === '_fi') {
            const m = avisoFin(S, hoje);
            if (m) enviados += await enviar(deps, uid, tokens, m.title, m.body, 'maxws-fin');
          } else if (it.id === '_n1' || it.id === '_n2') {
            if (descanso || (S.cfg || {}).nudge === false) continue;
            const m = lembreteHabito(it.id, S, pend, ativos.length - pend.length, ativos.length, it.s);
            if (m) enviados += await enviar(deps, uid, tokens, m.title, m.body, 'maxws' + it.id, URL + '?acao=rotina');
          } else if (it.id === '_gn') {
            const m = gastoNoite(S, hoje);
            if (m) enviados += await enviar(deps, uid, tokens, m.title, m.body, 'maxws-gasto', URL + '?acao=gasto');
          } else if (it.id === '_sono') {
            const so = S.sono || {};
            if (!so.on || !/^\d\d:\d\d$/.test(so.h || '')) continue;
            enviados += await enviar(deps, uid, tokens, '🌙 Daqui a 30 minutos é sua hora de dormir',
              'Às ' + so.h + '. Desliga as telas aos poucos e descansa: amanhã tem mais 💪', 'maxws-sono');
          } else if (String(it.id).startsWith('_dt')) {
            // v73: datas importantes no horário escolhido (no dia e, se pediu, 1 dia antes)
            const hh = String(it.id).slice(3), hr = hh.slice(0, 2) + ':' + hh.slice(2, 4), amanha = diasAntes(hoje, -1);
            for (const x of (Array.isArray(S.datas) ? S.datas : []).slice(0, 20)) {
              if (!x || (/^\d\d:\d\d$/.test(x.h || '') ? x.h : '09:00') !== hr) continue;
              const nm = (x.e ? x.e + ' ' : '') + String(x.n || '').slice(0, 40);
              if (dataCai(x, hoje)) enviados += await enviar(deps, uid, tokens, '📅 Hoje: ' + nm, 'Hoje é um dia importante pra você 💜', 'maxws-data-' + String(x.id || '').slice(0, 20));
              else if (x.a && dataCai(x, amanha)) enviados += await enviar(deps, uid, tokens, '📅 Amanhã: ' + nm, 'Amanhã é um dia importante pra você. Já se prepara 💜', 'maxws-data-' + String(x.id || '').slice(0, 20));
            }
          } else {
            const h = habs.find(x => String(x.id) === String(it.id));
            if (!h || feitos.includes(h.id) || !naData(h) || descanso) continue;
            enviados += await enviar(deps, uid, tokens, '⏰ ' + (h.e ? h.e + ' ' : '') + h.n, 'Hora do seu hábito! Toque para marcar como feito.', 'maxws-' + h.id, undefined, botaoFeito(hoje, h.id));
          }
        } catch (e) { console.log('falha ao enviar para', uid, e && e.message); }
      }
    }
  }

  // 1b) demais tarefas (depois dos lembretes, que têm horário)
  await seguro('senhas', () => senhas(deps));
  await seguro('expulsoes', () => expulsoes(deps));
  await seguro('exclusoes', () => exclusoes(deps));
  await seguro('indicacoes', () => indicacoes(deps));
  await seguro('pedidos de senha', () => pedidosSenha(deps));
  await seguro('e-mails de volta', () => emailsVolta(deps));
  await seguro('e-mail automatico de volta', () => emailsAuto(deps));
  const na = await seguro('avisos', () => avisosTodos(deps));
  await seguro('festas', () => festas(deps));
  await seguro('premio', () => premioMes(deps, meta));
  await seguro('testes', () => testes(deps, meta));
  await seguro('fimTeste', () => fimTeste(deps));
  await seguro('fimPremium', () => fimPremium(deps));
  const nr = await seguro('resumo', () => resumoSemana(deps, meta));
  await seguro('relatório do mês', () => relatorioMes(deps, meta));
  await seguro('teste de notificação', () => testesPush(deps));
  const np = await seguro('parcerias', () => parcerias(deps));
  const nf = await seguro('foto', () => fotoAviso(deps, meta));
  await seguro('ligas', () => ligas(deps, meta));
  await seguro('cakto', () => caktoSync(deps));
  const nm = await seguro('mensagens', () => mensagens(deps));

  // 2) aviso para o dono quando alguém se cadastra
  let sg = typeof meta.sg === 'number' ? meta.sg : now;
  if (typeof meta.sg === 'number') await seguro('cadastros', async () => {
    const novos = await db.collection('signups').where('t', '>', meta.sg).get();
    if (novos.docs.length) {
      sg = Math.max(sg, ...novos.docs.map(x => +(x.data() || {}).t || 0));
      const nomes = novos.docs.map(x => String((x.data() || {}).name || 'Alguém').slice(0, 30));
      const title = novos.docs.length === 1 ? '🆕 ' + nomes[0] + ' se cadastrou no MAXWS' : '🆕 ' + novos.docs.length + ' pessoas se cadastraram no MAXWS';
      for (const dono of await donosIds(db)) {
        const pd = await db.doc('push/' + dono).get();
        const tokens = ((pd && pd.exists && pd.data().tk) || []).filter(Boolean);
        if (!tokens.length) continue;
        try { enviados += await enviar(deps, dono, tokens, title, 'Toque para ver no painel do dono.', 'maxws-cadastro'); } catch (e) { console.log('falha aviso dono', e && e.message); }
      }
    }
  });

  await metaRef.set({ ate: atual, sg, tr: meta.tr, t: now, n: enviados + na + nr + np + nf + nm, err: ERRS }, { merge: true });
  console.log(`MAXWS: fatias ${slots.length}, contas lidas ${lidos}, notificações enviadas ${enviados + na}`);
  if (Object.keys(ERRS).length) console.log('MAXWS: falhas de envio', JSON.stringify(ERRS));
  return { slots, enviados, lidos, ate: atual, sg, err: ERRS };
}

module.exports = { ontemPend, ontemMsg, mensagens, dmTexto, semEmoji, dataCai, caixa, relatorioMes, testesPush, emailsVolta, emailsAuto, festas, botaoFeito, enviar, emTexto, emNome, emData, pedidosSenha, contaDoTel, run, avisoFin, descHoje, vencDe, rendaData, gastoNoite, recomenda, lembreteHabito, ligas, segundaSP, xpSemana, fotoAviso, parcerias, resumoSemana, horaLocal, exclusoes, fimTeste, fimPremium, liberarCompra, testes, caktoSync, planoDaVenda, senhas, expulsoes, avisosTodos, premioMes, indicacoes, mesAnterior, slotOf, diaLocal, saudacao, sumiu, FRASES };

if (require.main === module) {
  const { initializeApp, cert } = require('firebase-admin/app');
  const { getFirestore, FieldValue } = require('firebase-admin/firestore');
  const { getMessaging } = require('firebase-admin/messaging');
  const { getAuth } = require('firebase-admin/auth');
  if (!process.env.FIREBASE_SA) { console.error('Falta o segredo FIREBASE_SA no GitHub.'); process.exit(1); }
  initializeApp({ credential: cert(JSON.parse(process.env.FIREBASE_SA)) });
  // v71: e-mails pelo Gmail da MAXWS (senha de app guardada nos segredos do GitHub)
  let mailer = null;
  if (process.env.GMAIL_USER && process.env.GMAIL_PASS) {
    try {
      const tr = require('nodemailer').createTransport({ host: 'smtp.gmail.com', port: 465, secure: true, pool: true, maxConnections: 1, auth: { user: process.env.GMAIL_USER, pass: process.env.GMAIL_PASS } });
      mailer = { send: m => tr.sendMail({ from: { name: 'MAXWS', address: process.env.GMAIL_USER }, replyTo: process.env.GMAIL_USER, to: m.to, subject: m.subject, text: m.text, headers: m.headers }) };
    } catch (e) { console.log('sem nodemailer: e-mails desligados', e && e.message); }
  }
  run({ db: getFirestore(), fcm: getMessaging(), auth: getAuth(), FieldValue, mailer })
    .then(() => process.exit(0))
    .catch(e => { console.error(e); process.exit(1); });
}
