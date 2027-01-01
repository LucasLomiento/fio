// O agent.js no node, com um Slack de mentira (fetch falso) e um documento mínimo. Sem rede.
// Imprime um JSON com o que cada caso viu; teste/unidade.py confere.
//   node teste/agente.js [caminho do agent.js]
const fs = require("fs");
const AGENT = process.argv[2] || require("path").join(__dirname, "..", "fio", "pagejs", "agent.js");
const NOW = 1797600000;
let agora = NOW * 1000;
const ts = (s) => (NOW + s).toFixed(6);
function carregar(api, semDoc, config) {
  const ouvintes = {}, chamadas = [];
  let obsCb = null;
  const doc = {
    documentElement: semDoc ? null : { appendChild() {} }, head: null, body: null,
    getElementById: () => null, querySelectorAll: () => [], dispatchEvent() {},
    createElement: () => ({ dataset: {}, style: {}, setAttribute() {} }),
    addEventListener: (t, f) => { (ouvintes[t] = ouvintes[t] || []).push(f); },
  };
  const g = {
    location: { origin: "http://t", pathname: "/" },
    localStorage: { getItem: () => config ? config()
      : JSON.stringify({ teams: { T1: { token: "x", user_id: "U0ME001", name: "Aurora" } }, lastActiveTeamId: "T1" }) },
    fetch: async (url, opt) => {
      const m = url.split("/api/")[1], p = Object.fromEntries(new URLSearchParams(opt.body));
      chamadas.push([m, p]);
      const j = await api(m, p);
      return { status: j?.status || 200, headers: { get: () => null }, json: async () => j };
    },
    document: doc, MutationObserver: class { constructor(f) { obsCb = f; } observe() {} disconnect() {} },
    getComputedStyle: () => ({}), KeyboardEvent: class {}, Date: { now: () => agora },
    URLSearchParams, setTimeout, Promise, console, addEventListener() {}, removeEventListener() {},
  };
  g.window = g;
  const F = new Function(...Object.keys(g), fs.readFileSync(AGENT, "utf8") + "\nreturn window.__FIO;")(...Object.values(g));
  return { F, g, doc, ouvintes, chamadas, obs: (n) => obsCb([{ addedNodes: [n] }]) };
}
// páginas como o Slack: history da mais nova para a mais antiga (só com oldest, começando pelas mais antigas), replies
// da mais antiga para a mais nova
function pagina(l, p) {
  const lim = +p.limit, cur = +(p.cursor || 0);
  return { ok: true, messages: l.slice(cur, cur + lim), has_more: cur + lim < l.length,
           response_metadata: { next_cursor: cur + lim < l.length ? String(cur + lim) : "" } };
}
function historia(desc, p) {
  const l = desc.filter((x) => (!p.oldest || +x.ts > +p.oldest) && (!p.latest || +x.ts < +p.latest));
  if (!p.oldest || p.latest) return pagina(l, p);
  const r = pagina(l.slice().reverse(), p);
  return { ...r, messages: r.messages.reverse() };
}
function respostas(l, p) {
  const raiz = l[0];
  const resto = l.slice(1).filter((x) => !p.oldest || (p.inclusive ? +x.ts >= +p.oldest : +x.ts > +p.oldest));
  return pagina((!p.oldest || +raiz.ts >= +p.oldest ? [raiz] : []).concat(resto), p);
}
const msg = (t, txt, extra) => ({ type: "message", ts: t, user: "U0ANA01", text: txt, ...(extra || {}) });
(async () => {
  const r = {};
  // 1) injetado antes de a página existir: liga quando o documento chega (e uma vez só)
  {
    const { F, doc, ouvintes } = carregar(() => ({ ok: false }), true);
    r.adiado = [F.iniciado, (ouvintes.DOMContentLoaded || []).length];
    doc.documentElement = { appendChild() {} };
    ouvintes.DOMContentLoaded[0]();
    r.ligou = [F.iniciado, F._iniciar(), (ouvintes.pointerdown || []).length];
  }
  // 2) o item do menu: só num menu que abre logo depois do botão direito (ou do clique) numa mensagem
  {
    const { ouvintes, obs } = carregar(() => ({ ok: false }));
    const at = { "data-msg-channel-id": "C1", "data-msg-ts": ts(100) };
    const m = { closest: () => m, getAttribute: (a) => at[a] || null };
    const alvo = { closest: (s) => (s.includes("fio-menu-item") ? null : m) };
    const menu = () => { const x = { nodeType: 1, item: null, firstChild: null, matches: (s) => s === "[role='menu']",
      querySelector: () => x.item, querySelectorAll: () => [], insertBefore: (i) => { x.item = i; } }; return x; };
    const vistos = [];
    ouvintes.contextmenu[0]({ target: alvo });
    let x = menu(); obs(x); vistos.push(!!x.item);
    agora += 5000;
    x = menu(); obs(x); vistos.push(!!x.item);
    ouvintes.pointerdown[0]({ target: alvo, button: 0 });
    x = menu(); obs(x); vistos.push(!!x.item);
    ouvintes.pointerdown[0]({ target: { closest: () => null }, button: 0 });
    x = menu(); obs(x); vistos.push(!!x.item);
    r.menu = vistos;
  }
  // 3) nomes: falha de rede não vira o id para sempre; grupo com o primeiro nome, sem você
  {
    let rede = false;
    const pessoas = { U0ME001: { name: "caio", real_name: "Caio Lima" }, U0ANA01: { name: "ana", real_name: "Ana Prado" } };
    const { F } = carregar((m, p) => {
      if (m === "users.info") {
        if (!rede) throw new Error("rede");
        return pessoas[p.user] ? { ok: true, user: pessoas[p.user] } : { ok: false, error: "user_not_found" };
      }
      if (m === "conversations.info") return { ok: true, channel: { id: p.channel, is_mpim: true, name: "mpdm-ana--bia.nunes--caio-1" } };
      return { ok: false, error: "x" };
    });
    const n1 = await F.names(["U0ANA01", "U0SUMIU"]);
    rede = true;
    const n2 = await F.names(["U0ANA01"]);
    agora += 61000;
    const n3 = await F.names(["U0ANA01", "U0SUMIU"]);
    r.nomes = [n1.U0ANA01, n2.U0ANA01, n3.U0ANA01, n3.U0SUMIU, await F.channelName("G1")];
  }
  // 4) canal acompanhado: 12 threads antigas com resposta nova e 35 mensagens soltas depois
  {
    const desc = [], threads = {};
    for (let i = 0; i < 12; i++) {
      const t = ts(-7200 + i);
      desc.push(msg(t, "assunto " + i, { reply_count: 1, latest_reply: ts(-100 + i) }));
      threads[t] = [msg(t, "assunto " + i, { thread_ts: t }), msg(ts(-100 + i), "resposta nova " + i, { thread_ts: t })];
    }
    for (let i = 0; i < 35; i++) desc.push(msg(ts(-3600 + i), "solta " + i));
    desc.sort((a, b) => b.ts - a.ts);
    const { F } = carregar((m, p) => m === "conversations.history" ? historia(desc, p)
      : m === "conversations.replies" ? respostas(threads[p.ts], p)
      : m === "users.info" ? { ok: true, user: { name: "ana", real_name: "Ana Prado" } } : { ok: false });
    const novas = (h) => h.messages.filter((x) => /resposta nova/.test(x.text)).length;
    const h1 = await F.history("C1", ts(-3 * 3600), null, {});
    const ate = String(Math.max(...h1.messages.map((x) => +x.ts)));
    agora += 121000;
    const h2 = await F.history("C1", ate, null, h1.threads);
    r.threads = [novas(h1), novas(h2), Object.keys(h1.threads).filter((k) => threads[k]).length];
  }
  // 5) thread longa: ler e o chat trazem as respostas do fim; editar troca os blocos
  {
    const t = ts(-90000), l = [msg(t, "raiz", { thread_ts: t, reply_count: 250 })];
    for (let i = 1; i <= 250; i++) l.push(msg(ts(-90000 + i), "resposta " + i, { thread_ts: t }));
    l[250].user = "U0ME001";
    const dm = [msg(ts(-50), "pode revisar?", { reply_users: ["U0ME001"], reply_count: 1 }),
                msg(ts(-40), "img", { files: [{ id: "F1", name: "a.png", mimetype: "image/png", thumb_480: "http://t/480", thumb_1024: "http://t/1024" }] })];
    const { F, chamadas } = carregar((m, p) => m === "conversations.replies" ? respostas(l, p)
      : m === "conversations.history" ? historia(dm.slice().reverse(), p)
      : m === "users.info" ? { ok: true, user: { name: "ana", real_name: "Ana Prado" } }
      : m === "chat.update" ? { ok: true } : { ok: false });
    const ler = await F.ler("C1", t, null, 80);
    const c1 = await F.chat("C1", t, 50, null, true);
    const c2 = await F.chat("C1", t, 50, null, true);
    const d = await F.ler("D1", null, ts(-1000), 20);
    const ch = await F.chat("D1", null, 50, null, true);
    await F.editar("C1", t, "novo texto");
    const up = chamadas.find((c) => c[0] === "chat.update")[1];
    r.longa = [ler.messages.length, ler.messages[0].text, ler.messages[80].text,
               c1.mensagens.length, c1.mensagens[200].text, c2.mensagens.length, c2.mensagens[0].text, c2.mensagens[200].text,
               d.messages.map((x) => !!x.respondi), ch.mensagens[1].arquivos[0].grande, up.blocks];
  }
  // 6) a lista de conversas: uma falha no meio não apaga os nomes que já funcionavam
  {
    let falha = false;
    const { F } = carregar((m, p) => m === "client.counts" ? { ok: true, channels: [{ id: "C1", latest: ts(-10) }] }
      : m === "users.conversations" ? (falha ? { ok: false, error: "fatal_error" } : { ok: true, channels: [{ id: "C1", name: "geral" }] })
      : m === "users.info" ? { ok: true, user: { name: "caio", real_name: "Caio Lima" } } : { ok: false });
    const a = await F.recentes(10);
    falha = true; agora += 11 * 60000;
    const b = await F.recentes(10);
    r.recentes = [a.conversas[0].label, b.conversas[0].label];
  }
  // 7) favorita e conversa de seção paradas vêm além do limite; tipo de arquivo estranho some; apagada vai sem nome
  {
    const conv = [{ id: "C1", name: "geral" }, { id: "C2", name: "antigo" }, { id: "D9", is_im: true, user: "U0ANA01" }];
    const hist = [msg(ts(-20), "arquivos", { files: [{ id: "F1", name: "a", filetype: "<img src=x onerror=1>" },
                                                     { id: "F2", name: "b.pdf", filetype: "PDF" }] }),
                  { type: "message", subtype: "tombstone", user: "USLACKBOT", ts: ts(-30), text: "This message was deleted.", reply_count: 2 }];
    const { F, chamadas } = carregar((m, p) => m === "client.counts"
        ? { ok: true, channels: [{ id: "C1", latest: ts(-10) }, { id: "C2", latest: ts(-900000) }] }
      : m === "users.conversations" ? { ok: true, channels: conv }
      : m === "conversations.info" ? (p.channel === "C3" ? { ok: true, channel: { id: "C3", name: "fora" } } : { ok: false, error: "channel_not_found" })
      : m === "users.info" ? { ok: true, user: { name: "ana", real_name: "Ana Prado" } }
      : m === "conversations.history" ? { ok: true, messages: hist } : { ok: false });
    const infos = () => chamadas.filter((c) => c[0] === "conversations.info").length;
    const a = await F.recentes(1, ["C2", "D9", "C3", "C4", "x<"]);
    const n = infos();
    const b = await F.recentes(1, ["C3", "C4"]);   // menos de 10 min depois: não pergunta de novo
    const ch = await F.chat("C1", null, 50, null, true);
    r.extras = [a.conversas.map((x) => x.label), b.conversas.map((x) => x.label), n, infos(),
                ch.mensagens[0].userName, ch.mensagens[0].user, ch.mensagens[0].sistema, ch.mensagens[1].arquivos.map((f) => f.tipo)];
  }
  // 7b) a barra lateral do Slack: a ordem das seções, o que cada uma mostra, o emoji do espaço e as marcas das conversas
  {
    const sec = (id, tipo, prox, ids, x) => ({ channel_section_id: id, name: id, type: tipo, next_channel_section_id: prox, channel_ids_page: { channel_ids: ids || [] }, ...x });
    const secs = [sec("S2", "stars", "S3"), sec("S3", "standard", "S4", ["C2", "G9"], { emoji: ":norte:" }), sec("S1", "standard", "S2", ["C1"], { emoji: "rocket" }),
                  sec("S4", "direct_messages", "S5"), sec("S5", "channels", "S6"), sec("S6", "slack_connect", null)];
    let prefs = { sidebar_behavior: "hide_read_channels_unless_starred", channel_sort: "recent_dms", should_show_connect_section: false,
      channel_sections: JSON.stringify({ S1: { sidebar: "mentions", c: "1", sort: "priority" }, S4: { sidebar: "all", c: "0" } }),
      all_notifications_prefs: JSON.stringify({ channels: { C2: { muted: true } } }) }, boot = true;
    const gente = { U0ME001: {}, U0ANA01: {}, U0APP: { is_bot: true, agent_status: "not_an_agent" }, U0IA: { is_bot: true, agent_status: "agent" }, U0SIS: { profile: { always_active: true } } };
    const conv = [{ id: "C1", name: "a", priority: 0.123456 }, { id: "C2", name: "b" }, { id: "C3", name: "c", is_ext_shared: true },
      ...Object.keys(gente).map((u, i) => ({ id: "D" + i, is_im: true, user: u, properties: i === 1 ? { is_dormant: true } : {} })), { id: "G9", is_mpim: true, name: "mpdm-rui--ana--lucas-1" }];
    const { F, chamadas } = carregar((m, p) => m === "users.channelSections.list" ? { ok: true, channel_sections: secs }
      : m === "client.userBoot" ? (boot ? { ok: true, prefs, starred: ["C3"] } : { ok: false, error: "fatal_error" })
      : m === "emoji.list" ? { ok: true, emoji: { norte: "alias:sul", sul: "https://t/sul.png" } }
      : m === "client.counts" ? { ok: true, channels: [{ id: "C1", latest: ts(-10) }, { id: "C2", latest: ts(-40 * 86400) }, { id: "C3", latest: ts(-10) }], ims: [0, 1, 2, 3, 4].map((i) => ({ id: "D" + i, latest: ts(-40 * 86400) })) }
      : m === "users.conversations" ? { ok: true, channels: conv }
      : m === "users.info" ? { ok: true, user: { id: p.user, name: p.user.toLowerCase(), real_name: p.user, ...gente[p.user] } } : { ok: false });
    const ver = async () => (await F.secoes()).secoes.map((s) => [s.id, s.mostra, s.ordem, s.recolhida, s.ids.join("+"), s.emoji, s.imagem || "", !!s.fora].join(" "));
    r.secoes = [await ver()];
    const rec = await F.recentes(50, ["G9"]);
    r.marcas = rec.conversas.map((c) => c.id + ":" + ["app", "externa", "muda", "parada", "eu", "fechada", "prioridade"].filter((k) => c[k]).map((k) => k + (k === "prioridade" ? c[k] : "")).join("+"));
    boot = false; agora += 6 * 60000;
    r.secoes.push((await ver())[0]);                                                      // sem resposta: fica com o que já sabia
    boot = true; prefs = { sidebar_behavior: "show_mentions_only", channel_sort: "recent" }; await F.secoes();
    r.secoes.push((await ver()).map((x) => x.split(" ").slice(1, 4).join(" ")).join(","));
    r.secoes.push(chamadas.filter((c) => c[0] === "client.userBoot").length);
  }
  const ana = (m) => (m === "users.info" ? { ok: true, user: { name: "ana", real_name: "Ana Prado" } } : { ok: false });
  {
    const R = ts(-200), l = [msg(R, "raiz"), msg(ts(-100), "primeira"), msg(ts(-5), "segunda")];
    const { F, chamadas } = carregar((m, p) => m === "conversations.replies" ? respostas(l, p) : ana(m));
    const a = await F.ler("C1", R, null, 2, ""), b = await F.ler("C1", R, null, 2, a.proxima);
    r.pesquisaThread = [a.messages.map(x => x.text), b.messages.map(x => x.text), b.proxima,
      chamadas.filter(([m]) => m === "conversations.replies").map(([, p]) => p.cursor || "")];
  }
  // 8) resposta numa thread fora das 30 últimas e, logo depois, uma mensagem solta (o last_ts passa da resposta
  //    antes da varredura da semana): raiz sem resposta (acompanhada agora) e com respostas (Fio antigo, sem mapa)
  r.solta = [];
  for (const primeira of [true, false]) {
    agora = NOW * 1000;
    const R = ts(-3 * 3600), antigas = primeira ? [] : [ts(-3 * 3600 + 60), ts(-3 * 3600 + 120)];
    const raiz = msg(R, "assunto da manhã", { reply_count: antigas.length, latest_reply: antigas[antigas.length - 1] });
    const desc = [raiz], l = [msg(R, "assunto da manhã", { thread_ts: R })].concat(antigas.map((t) => msg(t, "antiga", { thread_ts: R })));
    for (let i = 0; i < 35; i++) desc.push(msg(ts(-3600 + i * 60), "solta " + i));
    const ordem = () => desc.sort((a, b) => b.ts - a.ts);
    ordem();
    const { F } = carregar((m, p) => m === "conversations.history" ? historia(desc, p)
      : m === "conversations.replies" ? respostas(l, p) : ana(m));
    let last = primeira ? "0" : desc[0].ts, conh = {}, viu = [];
    const coleta = async (t) => {
      agora = (NOW + t) * 1000;
      const h = await F.history("C1", last, null, conh);
      conh = { ...conh, ...h.threads };
      if (h.messages.length) last = String(Math.max(+last, ...h.messages.map((x) => +x.ts)));
      viu = viu.concat(h.messages.map((x) => x.text));
    };
    if (primeira) await coleta(0);
    await coleta(30);                                   // a varredura da semana
    raiz.reply_count++; raiz.latest_reply = ts(40);
    l.push(msg(ts(40), "<@U0ME001> preciso disso hoje", { thread_ts: R }));
    desc.push(msg(ts(70), "nova solta")); ordem();
    await coleta(80);                                   // o latest mudou: coleta comum
    await coleta(160);                                  // a varredura da semana seguinte
    await coleta(290);
    r.solta.push([viu.filter((x) => /preciso disso/.test(x)).length, viu.includes("nova solta")]);
  }
  // 8b) a raiz da tarefa já saiu da semana do canal. A resposta veio antes da última mensagem solta.
  {
    agora = NOW * 1000;
    const R = ts(-10 * 86400), vista = ts(-9 * 86400), prova = ts(-30), ultima = ts(-10);
    const l = [msg(R, "pode revisar?", { thread_ts: R }), msg(vista, "vou olhar", { thread_ts: R }),
               msg(prova, "feito", { thread_ts: R })];
    const { F, chamadas } = carregar((m, p) => m === "conversations.history" ? historia([msg(ultima, "solta")], p)
      : m === "conversations.replies" && p.ts === R ? respostas(l, p) : ana(m));
    const h1 = await F.history("C1", ultima, null, { [R]: vista }, true, [R]);
    const h2 = await F.history("C1", ultima, null, h1.threads, true, [R]);
    const desde = chamadas.filter(([m]) => m === "conversations.replies").map(([, p]) => p.oldest);
    r.tarefaAntiga = [h1.messages.map((x) => x.text), h1.messages[0]?.thread_ts === R, h1.threads[R] === prova,
                      h2.messages.length, desde[0] === vista, desde[1] === prova];
  }
  // 9) o Fio ficou fechado à noite: 8 threads com 25 respostas cada (200). Vêm as mais antigas e a coleta seguinte
  //    traz o resto
  {
    agora = NOW * 1000;
    const desc = [], threads = {};
    for (let i = 0; i < 8; i++) {
      const R = ts(-20 * 3600 + i), rs = [];
      for (let j = 0; j < 25; j++)
        rs.push(msg(ts(-8 * 3600 + i * 1000 + j), i === 0 && j === 3 ? "<@U0ME001> preciso disso hoje" : `t${i} r${j}`, { thread_ts: R }));
      desc.push(msg(R, "assunto " + i, { reply_count: 25, latest_reply: rs[24].ts }));
      threads[R] = [msg(R, "assunto " + i, { thread_ts: R })].concat(rs);
    }
    desc.sort((a, b) => b.ts - a.ts);
    const { F } = carregar((m, p) => m === "conversations.history" ? historia(desc, p)
      : m === "conversations.replies" ? respostas(threads[p.ts], p) : ana(m));
    const h1 = await F.history("C1", ts(-10 * 3600), null, {});
    agora += 121000;
    const h2 = await F.history("C1", String(Math.max(...h1.messages.map((x) => +x.ts))), null, h1.threads);
    r.noite = [h1.messages.length, h1.messages.some((x) => /preciso disso/.test(x.text)), h2.messages.length,
               new Set(h1.messages.concat(h2.messages).map((x) => x.ts)).size];
  }
  // 10) canal parado há 10 dias: uma chamada por coleta (sem buscar "o meio" toda vez)
  {
    agora = NOW * 1000;
    const desc = [];
    for (let i = 0; i < 10; i++) desc.push(msg(ts(-10 * 86400 + i), "velha " + i));
    desc.sort((a, b) => b.ts - a.ts);
    const { F, chamadas } = carregar((m, p) => m === "conversations.history" ? historia(desc, p) : ana(m));
    for (let k = 0; k < 3; k++) { await F.history("C1", desc[0].ts, null, {}); agora += 121000; }
    r.parado = chamadas.filter((c) => c[0] === "conversations.history").length;
  }
  // 10b) a consulta leve diz o que pode esperar você; a coleta pedida na hora não espera os 2 min da semana inteira
  {
    agora = NOW * 1000;
    const { F, chamadas } = carregar((m, p) => m === "conversations.history" ? historia([msg(ts(-50), "oi")], p)
      : m === "client.counts" ? { ok: true, channels: [{ id: "C1", latest: ts(-50), mention_count: 2 }, { id: "C2", latest: ts(-60), mention_count: 0 }],
        ims: [{ id: "D1", latest: ts(-5), mention_count: 1 }], mpims: [{ id: "G1", latest: null }], threads: { has_unreads: true, mention_count: 3 } } : ana(m));
    const u = await F.ultimas();
    r.leve = [u.diretas, u.marcas, Object.keys(u.ultimas).length];
    for (const inteira of [undefined, undefined, true]) await F.history("C1", ts(-100), null, {}, inteira);
    r.inteira = chamadas.filter((c) => c[0] === "conversations.history").map((c) => Number(c[1].limit));
  }
  // 10c) conversa movimentada: o print e os áudios que acabaram de chegar vêm (sem texto, vale o nome do arquivo), e no
  // canal com mais de 200 mensagens na semana também
  {
    agora = NOW * 1000;
    const desc = [msg(ts(-10), "", { subtype: undefined, files: [{ name: "audio_message.m4a", subtype: "slack_audio" }] }), msg(ts(-20), "", { files: [{ name: "image.png" }] })];
    for (let i = 0; i < 260; i++) desc.push(msg(ts(-100 - i * 60), "m" + i, { user: "U0ME001" }));
    const { F } = carregar((m, p) => m === "conversations.history" ? historia(desc, p) : ana(m));
    const l = (await F.ler("D1", null, ts(-7 * 86400), 20)).messages, h = (await F.history("C1", ts(-3600), null, {})).messages;
    // o áudio que o Slack transcreveu traz o que foi dito; sem transcrição, só o nome
    desc[0].files[0].transcription = { status: "complete", preview: { content: " Oi, pode trocar as fotos? ", has_more: true } };
    r.transcrito = (await F.ler("D1", null, ts(-15), 20)).messages.map((x) => x.text);
    desc[0].files[0].transcription = { status: "none" };
    r.movimentada = [l.length, ...l.slice(-3).map((x) => x.text), h.length, h[h.length - 1].text, (await F.ler("D1", null, ts(-150), 20)).messages.length];
  }
  // 11) a segunda página de uma thread falha: ler() avisa que ficou pela metade, e a coleta do canal não dá a thread
  //     como lida até o fim (aponta para onde parou e a próxima segue dali)
  {
    agora = NOW * 1000;
    const R = ts(-5000), l = [msg(R, "raiz", { thread_ts: R, reply_count: 180 })];
    for (let i = 1; i <= 180; i++) l.push(msg(ts(-5000 + i), "r" + i, { thread_ts: R }));
    const desc = [msg(R, "raiz", { reply_count: 180, latest_reply: l[180].ts })];
    let falha = true;
    const { F } = carregar((m, p) => m === "conversations.history" ? historia(desc, p)
      : m === "conversations.replies" ? (p.cursor && falha ? { ok: false, error: "fatal_error" } : respostas(l, { ...p, limit: 100 }))
      : ana(m));
    const a = await F.ler("C1", R, null, 80);
    const h1 = await F.history("C1", ts(-6000), null, { [R]: ts(-6000) });
    falha = false;
    const b = await F.ler("C1", R, null, 80);
    agora += 121000;
    const h2 = await F.history("C1", String(Math.max(...h1.messages.map((x) => +x.ts))), null, h1.threads);
    r.parcial = [a.incompleta, a.messages.every((x) => x.incompleta), b.incompleta, b.messages.some((x) => "incompleta" in x),
                 h1.messages.length, h1.threads[R] === l[99].ts, h2.messages.length];
  }
  // 12) raiz de app (webhook), de chamada (huddle) e apagada: a thread delas é lida (na coleta e na primeira leitura);
  //     a menção de um webhook chega ao ler() marcada como app
  {
    agora = NOW * 1000;
    const R1 = ts(-5000), R2 = ts(-4000), R3 = ts(-3000);
    const raizes = [
      { type: "message", subtype: "bot_message", bot_id: "B1", username: "Sentry", text: "", ts: R1,
        attachments: [{ fallback: "Erro no checkout" }], reply_count: 1, latest_reply: ts(-100) },
      { type: "message", subtype: "huddle_thread", user: "U0ANA01", text: "", ts: R2, reply_count: 1, latest_reply: ts(-90) },
      { type: "message", subtype: "tombstone", user: "USLACKBOT", text: "This message was deleted.", ts: R3,
        reply_count: 1, latest_reply: ts(-80) }];
    const textos = ["<@U0ME001> pega esse até amanhã 17h?", "da call: <@U0ME001> sobe o hotfix hoje", "<@U0ME001> revisa esse PR?"];
    const threads = {};
    raizes.forEach((x, i) => { threads[x.ts] = [{ ...x, thread_ts: x.ts }, msg(x.latest_reply, textos[i], { thread_ts: x.ts })]; });
    const plantao = { type: "message", subtype: "bot_message", username: "Plantão", text: "<@U0ME001> você está de plantão hoje", ts: ts(-60) };
    threads[plantao.ts] = [plantao];
    const desc = raizes.concat([msg(ts(-2000), "mensagem normal")]).sort((a, b) => b.ts - a.ts);
    const { F } = carregar((m, p) => m === "conversations.history" ? historia(desc, p)
      : m === "conversations.replies" ? respostas(threads[p.ts], p) : ana(m));
    const h = await F.history("C1", ts(-2500), null, {});
    const h0 = await F.history("C2", "0", null, {});
    const l = await F.ler("C1", plantao.ts, null, 80);
    r.raizes = [h.messages.map((x) => x.text), [R1, R2, R3].map((t) => h.threads[t] === threads[t][1].ts),
                h0.messages.length, [R1, R2, R3].every((t) => h0.threads[t]), l.messages.map((x) => [x.bot, x.mencionaMe])];
  }
  // 13) app em blocos e anexos (pré-texto, campos), mensagem compartilhada, menção de canal sem nome, avisos do sistema
  //     com o valor novo, a chamada (huddle), edição de mensagem já coletada, tema cortado sem partir o emoji
  {
    agora = NOW * 1000;
    const app = { type: "message", bot_id: "B2", bot_profile: { name: "Jira" }, text: "This content can't be displayed.", ts: ts(-60),
      blocks: [{ type: "header", text: { type: "plain_text", text: "Pedido de acesso" } },
               { type: "section", fields: [{ type: "mrkdwn", text: "*Quem:* <@U0RUI01>" }, { type: "mrkdwn", text: "*Sistema:* Jira" }] },
               { type: "actions", elements: [{ type: "button", text: { type: "plain_text", text: "Aprovar" } }] }] };
    const hook = { type: "message", subtype: "bot_message", username: "Deploy", text: "", ts: ts(-50),
      attachments: [{ pretext: "Deploy de produção terminou com erro", title: "aurora #812", fallback: "Deploy aurora #812",
                      fields: [{ title: "Responsável", value: "<@U0ME001>" }] }] };
    const blocos = { type: "message", bot_id: "B3", text: "", ts: ts(-40),
      attachments: [{ fallback: "[no preview available]", blocks: [{ type: "section", text: { type: "mrkdwn", text: "Build 42 falhou" } }] }] };
    const share = msg(ts(-30), "olha isso", { attachments: [{ is_share: true, author_name: "Rui Campos", text: "o deploy caiu",
      fallback: "[December 10th, 2026 6:08 PM] rui: o deploy caiu", from_url: "http://t/archives/C9/p1" }] });
    const link = msg(ts(-20), "veja https://x.com", { attachments: [{ from_url: "https://x.com", title: "X", text: "prévia do site" }] });
    // a prévia que um app (GitHub) faz do link colado: não vem from_url
    const unfurl = msg(ts(-25), "valeu! <https://github.com/org/repo/pull/12>", { attachments: [{ is_app_unfurl: true,
      app_unfurl_url: "https://github.com/org/repo/pull/12", title: "#12 Por que o login falha?", fallback: "[no preview available]",
      text: "Corrige o login. TODO: <@U0ME001> atualizar a doc até sexta" }] });
    const canal = msg(ts(-10), "postei em <#C0SALES|> e em <#C0NOVO>");
    const topico = { type: "message", subtype: "channel_topic", user: "U0ANA01", text: "set the channel topic: Sprint 12",
                     topic: "Sprint 12 &amp; entrega <@U0ANA01>", ts: ts(-70) };
    const huddle = { type: "message", subtype: "huddle_thread", user: "U0ANA01", text: "", ts: ts(-80), thread_ts: ts(-80), reply_count: 2 };
    const privado = { type: "message", subtype: "channel_convert_to_private", user: "U0ANA01",
                      text: "<@U0ANA01> made this channel private.", ts: ts(-90) };
    const editada = msg(ts(-5000), "<@U0ME001> preciso do relatório até quinta", { edited: { user: "U0ANA01", ts: ts(-5) } });
    const grupo = msg(ts(-12), "cc <!subteam^S0DEV> e <!subteam^S0SUMIU|> até <!date^1797600000^{date_short}|18 de dez>");
    const desc = [app, hook, blocos, share, link, unfurl, canal, topico, huddle, privado, editada, grupo].sort((a, b) => b.ts - a.ts);
    const tema = "x".repeat(139) + "\ud83d\ude00 fim";
    const { F, chamadas } = carregar((m, p) => m === "conversations.history" ? historia(desc, p)
      : m === "client.counts" ? { ok: true, channels: [{ id: "C0SALES", latest: ts(-10) }] }
      : m === "users.conversations" ? { ok: true, channels: [{ id: "C0SALES", name: "sales-system", topic: { value: tema } }] }
      : m === "conversations.info" ? (p.channel === "C0NOVO" ? { ok: true, channel: { id: "C0NOVO", name: "novo" } } : { ok: false, error: "x" })
      : m === "search.messages" ? { ok: true, messages: { matches: [{ ...share, channel: { id: "C1", name: "geral" } },
          { ts: ts(-15), username: "Plantão", text: "<@U0ME001> plantão", channel: { id: "C1", name: "geral" } }] } }
      : m === "usergroups.list" ? { ok: true, usergroups: [{ id: "S0DEV", handle: "devs" }] }
      : m === "conversations.replies" && p.ts === app.ts ? { ok: true, messages: [{ ...app, thread_ts: app.ts, reply_count: 1 }] }
      : ana(m));
    const th = await F.threadOf("C1", app.ts);   // a thread de raiz de app que se passa a acompanhar: o título
    const rec = await F.recentes(10);
    const c = await F.chat("C1", null, 50, null, true);
    await F.chat("C1", null, 50, null, true);
    const por = (ts_) => c.mensagens.find((x) => x.ts === ts_);
    const h = await F.history("C1", ts(-1000), null, {});
    const hp = (ts_) => (h.messages.find((x) => x.ts === ts_) || {}).text;
    const meus = await F.textosDe("U0ANA01", 1);
    const men = await F.mentions(0, 20);
    r.conteudo = [
      por(app.ts).text, por(hook.ts).anexos[0].texto, por(blocos.ts).anexos[0].texto, por(link.ts).anexos[0].texto,
      por(canal.ts).text, chamadas.filter((x) => x[0] === "conversations.info" && x[1].channel === "C0NOVO").length,
      por(topico.ts).sistema, [por(huddle.ts).sistema, por(huddle.ts).respostas, por(huddle.ts).thread_ts === huddle.ts],
      por(privado.ts).sistema,
      [hp(app.ts), hp(share.ts), hp(link.ts), hp(canal.ts), !!(h.messages.find((x) => x.ts === app.ts) || {}).bot],
      h.editadas.map((x) => [x.text, x.editada, x.mencionaMe]), meus.mensagens[0].text, men.matches.map((x) => [x.bot, x.userName]),
      [rec.conversas[0].tema.length, /[\ud800-\udbff]$/.test(rec.conversas[0].tema)],
      [por(grupo.ts).text, hp(grupo.ts), chamadas.filter((x) => x[0] === "usergroups.list").length],
      [hp(unfurl.ts), (h.messages.find((x) => x.ts === unfurl.ts) || {}).mencionaMe], th && th.texto];
  }
  // 13b) mensagem encaminhada: de que conversa é, quem escreveu e quem estava marcado
  {
    const de = { is_share: true, author_id: "U0ANA01", author_name: "Ana Prado", text: "<@U0RUI01> consegue mover as pastas?", fallback: "x" };
    const { F } = carregar((m, p) => m === "conversations.history" ? historia([
      msg(ts(-10), "", { attachments: [{ ...de, channel_id: "C1", ts: "1780000000.000100", from_url: "http://t/archives/C1/p1780000000000100?thread_ts=1779999999.000200&cid=C1" }] }),
      msg(ts(-20), "olha", { attachments: [{ is_msg_unfurl: true, text: "oi", from_url: "http://t/archives/C2/p1780000000000300" }] }),
      msg(ts(-30), "site", { attachments: [{ from_url: "https://x.com/archives/C3/p1780000000000300", title: "X" }] })], p) : ana(m));
    r.partilha = (await F.ler("D1", null, ts(-1000), 20)).messages.map((x) => (x.partilha || []).map((y) => [y.channel, y.ts, y.thread_ts, y.user, y.text]));
  }
  // 14) versão nova do agente na mesma página: a anterior solta os ouvintes e o observador
  {
    const ouvintes = {}, desligou = [];
    const doc = { documentElement: { appendChild() {} }, head: null, body: null, getElementById: () => null,
      querySelectorAll: () => [], createElement: () => ({ dataset: {}, style: {}, setAttribute() {} }),
      addEventListener: (t, f) => { (ouvintes[t] = ouvintes[t] || []).push(f); },
      removeEventListener: (t, f) => { ouvintes[t] = (ouvintes[t] || []).filter((x) => x !== f); } };
    const g = { location: { origin: "http://t", pathname: "/" }, localStorage: { getItem: () => "{}" },
      fetch: async () => ({ status: 200, headers: { get: () => null }, json: async () => ({ ok: false }) }), document: doc,
      MutationObserver: class { observe() {} disconnect() { desligou.push(1); } }, getComputedStyle: () => ({}),
      KeyboardEvent: class {}, Date: { now: () => agora }, URLSearchParams, setTimeout, Promise, console,
      addEventListener: doc.addEventListener, removeEventListener: doc.removeEventListener };
    g.window = g;
    const fonte = fs.readFileSync(AGENT, "utf8");
    for (const v of ["v1", "v2"])
      new Function(...Object.keys(g), fonte.replace('const V = "dev"', `const V = "${v}"`))(...Object.values(g));
    r.versoes = [(ouvintes.click || []).length, (ouvintes.contextmenu || []).length, (ouvintes.pointerdown || []).length,
                 (ouvintes.resize || []).length, desligou.length, g.__FIO.v, g.__FIO.iniciado];
  }
  // 15) a sessão: a última resposta boa, o token recusado, entrar de novo sem recarregar a página e sair da conta
  {
    const conta = (tk) => JSON.stringify({ teams: { T1: { token: tk, user_id: "U0ME001", name: "Aurora" } }, lastActiveTeamId: "T1" });
    let cfgTxt = conta("x"), resposta = { ok: true, channels: [] };
    const doc = { documentElement: { appendChild() {} }, head: null, body: null, getElementById: () => null,
      querySelectorAll: () => [], createElement: () => ({ dataset: {}, style: {}, setAttribute() {} }),
      addEventListener() {}, removeEventListener() {} };
    const g = { location: { origin: "http://t", pathname: "/" }, localStorage: { getItem: () => cfgTxt },
      fetch: async () => ({ status: 200, headers: { get: () => null }, json: async () => resposta }), document: doc,
      MutationObserver: class { observe() {} disconnect() {} }, getComputedStyle: () => ({}),
      KeyboardEvent: class {}, Date: { now: () => agora }, URLSearchParams, setTimeout, Promise, console, addEventListener() {}, removeEventListener() {} };
    g.window = g;
    const F = new Function(...Object.keys(g), fs.readFileSync(AGENT, "utf8") + "\nreturn window.__FIO;")(...Object.values(g));
    const vistos = [], t0 = agora;
    const ver = () => { const m = F.me(); vistos.push([m.hasToken, m.erroLogin || null, m.ultimoOk ? m.ultimoOk - t0 : null,
                                                        "token" in m]); };
    ver();
    await F.ultimas(); ver();                                   // respondeu: a hora conta
    agora += 1000; resposta = { ok: false, error: "invalid_auth" };
    await F.ultimas(); ver();                                   // recusou o token
    cfgTxt = conta("y"); ver();                                 // entrou de novo, sem recarregar
    resposta = { ok: false, error: "invalid_auth" }; await F.ultimas();
    agora += 61000; resposta = { ok: true };
    ver(); await new Promise((ok) => setTimeout(ok, 0)); ver(); // o mesmo token: confere de novo e volta
    cfgTxt = "{}"; resposta = { ok: false, error: "invalid_auth" };
    await F.ultimas(); ver();                                   // saiu da conta: o token recusado e nenhum no lugar
    r.sessao = vistos;
  }
  // 16) as pessoas do espaço: uma página que falha na releitura de hora em hora não troca a lista boa por uma cortada
  {
    agora = NOW * 1000;
    let falha = false;
    const pessoa = (id, nome) => ({ id, name: nome.toLowerCase(), real_name: nome, profile: {} });
    const { F } = carregar((m, p) => m !== "users.list" ? { ok: false }
      : !p.cursor ? { ok: true, members: [pessoa("U0ANA01", "Ana")], response_metadata: { next_cursor: "2" } }
      : falha ? { ok: false, error: "fatal_error" } : { ok: true, members: [pessoa("U0RUI01", "Rui")] });
    const nomes = (x) => (x.ok ? x.usuarios.map((u) => u.nome) : x.error);
    const vistos = [nomes(await F.usuarios())];
    agora += 3601e3; falha = true;
    vistos.push(nomes(await F.usuarios()));                     // a segunda página falhou: avisa, sem lista cortada
    falha = false;
    vistos.push(nomes(await F.usuarios()));                     // a próxima tenta de novo
    r.usuarios = vistos;
  }
  // 17) mais de um espaço no Slack: o token do espaço seguido é recusado com outro espaço aberto. O Fio relê o mesmo
  //     espaço (não troca calado); só cai no espaço aberto quando o seguido sumiu da configuração
  {
    agora = NOW * 1000;
    const conta = (t1, ativo) => JSON.stringify({ lastActiveTeamId: ativo, teams: Object.assign(
      t1 ? { T1: { token: t1, user_id: "U0ME001", name: "Aurora" } } : {}, { T2: { token: "z", user_id: "U0ME002", name: "Cliente" } }) });
    let cfgTxt = conta("x", "T1"), recusado = null;
    const { F } = carregar((m, p) => (p.token === recusado ? { ok: false, error: "invalid_auth" } : { ok: true, channels: [] }),
                           false, () => cfgTxt);
    const vistos = [];
    const ver = () => { const m = F.me(); vistos.push([m.teamId, m.userId, m.erroLogin || null]); };
    ver();
    cfgTxt = conta("x", "T2"); recusado = "x";                  // abriu o outro espaço no Slack; o token do seguido venceu
    await F.ultimas(); ver(); ver();
    cfgTxt = conta("y", "T2"); ver();                           // entrou de novo no espaço seguido
    recusado = "y"; await F.ultimas();
    cfgTxt = conta(null, "T2"); ver();                          // o espaço seguido saiu do Slack
    r.espacos = vistos;
  }
  // 18) os modelos de uma rotina: só mensagens suas e só desta conversa; sem achado na busca, vale o histórico
  {
    const eu = (t, txt, extra) => msg(t, txt, { user: "U0ME001", ...extra });
    let achadas = [{ ...eu(ts(-50), "Resumo da semana"), channel: { id: "C1" } }, { ...eu(ts(-40), "de outro canal"), channel: { id: "C2" } },
      { ...msg(ts(-30), "da Ana"), channel: { id: "C1" } }, { ...eu(ts(-20), "", { files: [{ name: "horas.xlsx" }], permalink: "https://t.slack.com/archives/C1/p1?thread_ts=77.5&cid=C1" }), channel: { id: "C1" } }];
    const { F, chamadas } = carregar((m, p) => (m === "conversations.info" ? { ok: true, channel: p.channel === "D1" ? { id: "D1", is_im: true, user: "U0ANA01" } : { id: "C1", name: "aurora" } }
      : m === "search.messages" ? { ok: true, messages: { matches: achadas } }
      : historia([eu(ts(-10), "relatório novo"), msg(ts(-15), "da Ana"), eu(ts(-16), "outra coisa")], p)));
    const a = await F.minhasEm("C1", "");
    const q1 = chamadas.find((x) => x[0] === "search.messages")[1].query;
    achadas = [];
    const b = await F.minhasEm("D1", "relatório");
    r.modelos = [a.itens.map((x) => [x.texto, x.arquivos, x.th]), q1, chamadas.filter((x) => x[0] === "search.messages")[1][1].query,
      b.itens.map((x) => x.texto), chamadas.some((x) => /post|update|delete/i.test(x[0]))];
  }
  // 19) listas: "- " e "• " saem como lista de verdade (rich_text_list); sem lista, só o text; e o caminho de volta
  {
    const { F, chamadas } = carregar(() => ({ ok: true, ts: "1.1", messages: [] }));
    const de = (i) => { const p = chamadas[i][1]; return [p.text, p.blocks ? JSON.parse(p.blocks)[0].elements : p.blocks || null, p.initial_comment || null]; };
    await F.post("C1", "sem lista - só um traço", null);
    await F.post("C1", "*Hoje* <@U0ANA01|Ana>:\n- um &amp; _dois_ `a_b`\n    - <https://x.y/a_b|link> :tada:\n- três\n\nfim 10:30:45", null);
    await F.post("C1", "2. b\n3. c\n```\n- código\n```\n&gt; citado\n• x https://x.y/z.", null);
    await F.agendar("C1", "• a", NOW + 900, null);
    await F.editar("C1", "1.1", "- a");
    await F.upConcluir([{ id: "F1" }], "C1", null, "- a");
    await F.upConcluir([{ id: "F1" }], "C1", null, "oi");
    r.listas = chamadas.map((_, i) => de(i));
    const outro = carregar((m, p) => (p.blocks ? { ok: false, error: "invalid_blocks" } : { ok: true, ts: "2.2" }));
    r.recusada = [await outro.F.post("C1", "- a", "9.9"), outro.chamadas.map((c) => [c[1].text, !!c[1].blocks, c[1].thread_ts])];
    r.escritaUmaVez = [];
    for (const recusa of [{ error: "invalid_blocks" }, { error: "ratelimited" }, { status: 429, error: "http_429" }]) {
      const { F, chamadas } = carregar(() => ({ ok: false, ...recusa }));
      await Promise.all([F.post("C1", "- a"), F.editar("C1", "1.1", "- a"), F.agendar("C1", "- a", NOW + 900),
        F.upConcluir([{ id: "F1" }], "C1", null, "- a"), F.upPedir("a.txt", 1), F.reagir("C1", "1.1", "ok", false),
        F.reagir("C1", "1.1", "ok", true), F.apagar("C1", "1.1"), F.desagendar("C1", "Q1")]);
      r.escritaUmaVez.push(chamadas.map(([m]) => m));
    }
    const app = { type: "message", ts: ts(-5), user: "U0ANA01", text: "", blocks: [{ type: "rich_text", elements: [
      { type: "rich_text_section", elements: [{ type: "text", text: "Itens:\n" }] },
      { type: "rich_text_list", style: "bullet", indent: 0, elements: [{ type: "rich_text_section", elements: [{ type: "text", text: "a" }] }] },
      { type: "rich_text_list", style: "bullet", indent: 1, elements: [{ type: "rich_text_section", elements: [{ type: "text", text: "b" }] }] },
      { type: "rich_text_list", style: "ordered", indent: 0, offset: 1, elements: [{ type: "rich_text_section", elements: [{ type: "text", text: "c" }] }] }] }] };
    r.listaDeApp = (await carregar((m) => (m === "conversations.history" ? { ok: true, messages: [app] } : { ok: true, user: { name: "ana" } }))
      .F.ler("C1", null, ts(-100), 5)).messages[0].text;
  }
  // 20) agenda: a tela inicial do app Google Calendar, um dia por vez
  {
    const zero = NOW - (NOW % 86400), DIA = 86400, H = { "2026-12-18": zero, "2026-12-19": zero + DIA, "2026-12-20": zero + 2 * DIA };
    const secao = (texto, id) => ({ type: "section", text: { type: "mrkdwn", text: texto }, accessory: id ? { action_id: id } : undefined });
    const evs = { "2026-12-18": ["Daily"], "2026-12-19": ["Planejamento"], "2026-12-20": [] };
    const monta = (op) => {
      const est = { dia: op.dia || "2026-12-20", n: 1, escolhas: [] };
      const tela = () => ({ id: "V1", bot_id: "B1", app_installed_team_id: "T1", hash: "1." + est.n, state: { values: {} }, blocks: op.semConta ? [secao("Connect")] : [
        secao(`*<!date^${H[est.dia]}^{date_long_pretty}|x>*`), { type: "actions", block_id: "b1", elements: [{ type: "datepicker", action_id: "calendar_agenda_datepicker" }] },
        ...evs[est.dia].flatMap((n) => [secao(n, "calendar_event_overflow:x:RSVP_ACCEPTED"), { type: "actions", elements: [{ action_id: "calendar_event_join:x", url: "https://meet.google.com/abc" }] }])] });
      const nomes = { U0ANA01: ["Google Calendar", false], U0GC: ["Google Calendar", true] };
      const c = carregar((m, p) => {
        if (m === "users.conversations") return { ok: true, channels: [{ id: "D1", is_im: true, user: "U0ANA01" }, ...(op.semApp ? [] : [{ id: "D2", is_im: true, user: "U0GC" }])] };
        if (m === "users.info") return { ok: true, user: { name: p.user, real_name: nomes[p.user][0], is_bot: nomes[p.user][1] } };
        if (m === "conversations.info") return op.recusa ? { ok: false, error: "ratelimited" } : { ok: true, channel: {}, home_view: tela() };
        if (m === "conversations.history") return { ok: true, messages: [{ ts: ts(-9), text: `*Today* | <!date^${H["2026-12-18"]}^{date_long}|x>`, attachments: [{ blocks: [secao("Da manhã"), secao("*Going?* No")] }] }] };
        if (m === "blocks.actions") { const a = JSON.parse(p.actions)[0]; est.escolhas.push(a.selected_date); if (!op.muda && a.block_id === "b1") { est.dia = a.selected_date; est.n++; } return { ok: true }; }
        return { ok: false, error: m };
      });
      return { ...c, est };
    };
    const pede = (dia, clique, canal) => ({ canal: canal || null, dia, de: H[dia], ate: H[dia] + DIA, hoje: "2026-12-18", clique: !!clique });
    const textos = (x) => (x.itens || []).slice(1).map((i) => i.texto);
    const a = monta({}), x = await a.F.agenda(pede("2026-12-18"));
    r.agenda = { hoje: [x.ok, x.canal, textos(x), a.est.escolhas.slice()], sala: x.itens[1].entrar };
    a.est.escolhas.length = 0;
    const y = await a.F.agenda(pede("2026-12-19", true));
    r.agenda.outro = [y.ok, textos(y), a.est.escolhas.slice()];
    const b = monta({}); b.g.location.pathname = "/client/T1/D2";
    const z = await b.F.agenda(pede("2026-12-18", false, "D2"));
    r.agenda.aberta = [z.ocupada, z.itens.map((i) => i.texto), b.est.escolhas];
    for (const k of ["semApp", "semConta"]) { const c = monta({ [k]: true }), w = await c.F.agenda(pede("2026-12-18")); r.agenda[k] = [w.ok, w.ausente, c.est.escolhas.length]; }
    const q = await monta({ muda: true }).F.agenda(pede("2026-12-19", true)); r.agenda.muda = [q.ok, q.error];
    const s = await monta({ recusa: true }).F.agenda(pede("2026-12-18", false, "D2")); r.agenda.recusa = [s.ok, s.error];
  }
  console.log(JSON.stringify(r));
})().catch((e) => { console.log(JSON.stringify({ erro: String(e && e.stack || e) })); });
