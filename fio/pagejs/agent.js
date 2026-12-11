/* Fio — roda DENTRO da página do Slack (injetado pela porta de depuração).
 *
 * Não altera nenhum arquivo do Slack: é código vivo na aba, igual ao que um
 * atalho de teclado do próprio Slack faria. Faz três coisas:
 *   1. Põe um botão discreto "Acompanhar com o Claude" ao passar o mouse numa
 *      mensagem (e tenta entrar no menu de botão direito do Slack).
 *   2. Expõe window.__FIO para o Fio ler as conversas acompanhadas, pela mesma
 *      sessão autenticada que você já usa (o token fica NA PÁGINA; só o texto
 *      das mensagens vai para o app).
 *   3. Mantém uma fila de "acompanhar isto" que o app esvazia.
 *
 * Conferido no Slack real (4.53, dez/2026): cada mensagem é um
 * [data-qa=message_container] com data-msg-ts e data-msg-channel-id; a API
 * responde em app.slack.com/api (o domínio do time recusa por CORS); boa parte
 * das conversas acontece em threads (conversations.replies).
 *
 * Tudo com try/catch: se o Slack mudar um seletor, o resto continua.
 */
(function () {
  const V = 11; // mudou este arquivo? suba aqui e o VERSAO_AGENTE da ponte
  if (window.__FIO && window.__FIO.v === V) return;

  const origin = location.origin.endsWith("/") ? location.origin : location.origin + "/";
  const MSG_SEL = "[data-qa='message_container'], .c-message_kit__message, .c-message";
  const ID_RE = /^[CDG][A-Z0-9]{6,}$/;
  const userCache = {};   // id -> nome
  const avatarCache = {}; // id -> url da foto (48 px)
  const chanCache = {};
  const pending = []; // pedidos de acompanhar vindos do clique
  let meCache = null;

  function readConfig() {
    try {
      const cfg = JSON.parse(localStorage.getItem("localConfig_v2") || "{}");
      const teams = cfg.teams || {};
      let tid = cfg.lastActiveTeamId;
      if (!tid || !teams[tid]) tid = Object.keys(teams)[0];
      const t = teams[tid] || {};
      return { teamId: tid, userId: t.user_id, token: t.token, teamName: t.name, origin,
               teamUrl: t.url || origin };
    } catch (e) {
      return { origin, error: String(e) };
    }
  }

  function me() {
    if (!meCache) meCache = readConfig();
    // nunca devolver o token para fora da página
    const { token, ...safe } = meCache;
    safe.hasToken = !!token;
    return safe;
  }

  async function api(method, params, tentativa) {
    const cfg = meCache || (meCache = readConfig());
    const body = new URLSearchParams();
    if (cfg.token) body.set("token", cfg.token);
    for (const k in params) if (params[k] != null) body.set(k, params[k]);
    const r = await fetch(origin + "api/" + method, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded; charset=utf-8" },
      body: body.toString(),
      credentials: "include",
    });
    let j;
    try { j = await r.json(); } catch (e) { j = { ok: false, error: "http_" + r.status }; }
    if ((r.status === 429 || j.error === "ratelimited") && (tentativa || 0) < 2) {
      const espera = Math.min(15, parseFloat(r.headers.get("Retry-After") || "3") || 3);
      await new Promise((ok) => setTimeout(ok, espera * 1000));
      return api(method, params, (tentativa || 0) + 1);
    }
    return j;
  }

  async function resolveUsers(ids) {
    const miss = [...new Set(ids.filter((id) => id && !userCache[id]))];
    for (const id of miss) {
      try {
        const r = await api("users.info", { user: id });
        if (r.ok && r.user) {
          const pr = r.user.profile || {};
          userCache[id] = r.user.real_name || pr.real_name || pr.display_name || r.user.name || id;
          avatarCache[id] = pr.image_72 || pr.image_48 || null;
        } else userCache[id] = id;
      } catch (e) {
        userCache[id] = id;
      }
    }
    return ids.map((id) => (id && userCache[id]) || id || "?");
  }

  function permalink(channel, ts, threadTs) {
    const cfg = meCache || (meCache = readConfig());
    let base = cfg.teamUrl || origin;
    if (!base.endsWith("/")) base += "/";
    let u = base + "archives/" + channel + "/p" + String(ts).replace(".", "");
    if (threadTs && threadTs !== ts) u += "?thread_ts=" + threadTs + "&cid=" + channel;
    return u;
  }

  // texto da mensagem; arquivos e anexos sem texto viram uma linha descritiva
  function textOf(x) {
    let t = x.text || "";
    const files = (x.files || []).map((f) => f.title || f.name).filter(Boolean);
    if (files.length) t += (t ? "\n" : "") + "📎 " + files.join(", ");
    if (!t && x.attachments && x.attachments.length)
      t = x.attachments.map((a) => a.fallback || a.text || a.title || "").filter(Boolean).join("\n");
    return t;
  }
  function useful(x) {
    return x && x.type === "message" && textOf(x) &&
      (x.subtype == null || x.subtype === "thread_broadcast" || x.subtype === "file_share");
  }

  async function fmt(channel, msgs) {
    const names = await resolveUsers(msgs.map((x) => x.user));
    return msgs.map((x, i) => ({
      ts: x.ts,
      user: x.user,
      userName: names[i],
      avatar: avatarCache[x.user] || null,
      text: textOf(x),
      reply_count: x.reply_count || 0,
      thread_ts: x.thread_ts && x.thread_ts !== x.ts ? x.thread_ts : null,
      permalink: permalink(channel, x.ts, x.thread_ts),
    }));
  }

  // Respostas de uma thread depois de oldestTs (com páginas: thread com mais de 200 respostas não trava)
  async function replies(channel, threadTs, oldestTs) {
    const old = parseFloat(oldestTs || 0);
    let todas = [], cursor = null;
    for (let n = 0; n < 3; n++) {
      const q = { channel, ts: threadTs, limit: 200 };
      if (old) q.oldest = tsSlack(String(oldestTs));
      if (cursor) q.cursor = cursor;
      const r = await api("conversations.replies", q);
      if (!r.ok) {
        if (!n) return { ok: false, error: r.error };
        break;
      }
      todas = todas.concat(r.messages || []);
      cursor = r.has_more && r.response_metadata && r.response_metadata.next_cursor;
      if (!cursor) break;
    }
    const vistas = new Set();
    return { ok: true, messages: todas.filter((x) => useful(x) && parseFloat(x.ts) > old && !vistas.has(x.ts) && vistas.add(x.ts)) };
  }

  // Mensagens novas (depois de oldestTs) de uma conversa acompanhada.
  //  - com threadTs: a thread inteira (pai + respostas);
  //  - sem threadTs: o canal/DM, INCLUINDO respostas novas nas threads dele —
  //    no Slack real quase tudo acontece em thread.
  async function history(channel, oldestTs, threadTs) {
    const old = parseFloat(oldestTs || 0);
    let msgs = [];
    if (threadTs) {
      const r = await replies(channel, threadTs, old);
      if (!r.ok) return { ok: false, error: r.error, channel };
      msgs = r.messages;
    } else {
      const r = await api("conversations.history", { channel, limit: 30 });
      if (!r.ok) return { ok: false, error: r.error, channel };
      let roots = (r.messages || []).filter(useful);
      // a conversa andou mais de 30 mensagens desde a última vez (o Fio ficou fechado): busca o meio
      const brutas = r.messages || [];
      const maisVelha = brutas.length ? Math.min(...brutas.map((x) => parseFloat(x.ts))) : 0;
      if (old && r.has_more && maisVelha > old) {
        let cursor = null;
        for (let n = 0; n < 3; n++) {
          const r2 = await api("conversations.history", {
            channel, limit: 200, oldest: tsSlack(String(old)), latest: tsSlack(String(maisVelha)), cursor });
          if (!r2.ok) break;
          roots = roots.concat((r2.messages || []).filter(useful));
          cursor = r2.has_more && r2.response_metadata && r2.response_metadata.next_cursor;
          if (!cursor) break;
        }
      }
      msgs = roots.filter((x) => parseFloat(x.ts) > old);
      // threads com resposta nova; na primeira leitura, só as 5 mais recentes
      let threads = roots.filter((x) => x.reply_count > 0 && parseFloat(x.latest_reply || 0) > old);
      threads.sort((a, b) => parseFloat(b.latest_reply) - parseFloat(a.latest_reply));
      threads = threads.slice(0, old ? 10 : 5);
      for (const t of threads) {
        try {
          const rr = await replies(channel, t.ts, old);
          if (rr.ok) msgs = msgs.concat(rr.messages.filter((x) => x.ts !== t.ts));
        } catch (e) {}
      }
    }
    const seen = new Set();
    msgs = msgs.filter((x) => !seen.has(x.ts) && seen.add(x.ts))
      .sort((a, b) => parseFloat(a.ts) - parseFloat(b.ts))
      .slice(old ? -150 : -60);
    const cfg = meCache || (meCache = readConfig());
    const out = await fmt(channel, msgs);
    out.forEach((m, i) => { m.mencionaMe = (msgs[i].text || "").includes("<@" + cfg.userId + ">"); });
    return { ok: true, channel, messages: out };
  }

  // A mensagem (channel, ts) faz parte de uma thread? Devolve o thread_ts do pai
  // e um trecho do pai (para dar nome à conversa), ou null se for mensagem solta.
  async function threadOf(channel, ts) {
    try {
      const r = await api("conversations.replies", { channel, ts, limit: 1 });
      const m = r.ok && r.messages && r.messages[0];
      if (!m || !m.thread_ts) return null;
      if (m.thread_ts === m.ts && !(m.reply_count > 0)) return null;
      let pai = m;
      if (m.thread_ts !== m.ts) {
        const rp = await api("conversations.replies", { channel, ts: m.thread_ts, limit: 1 });
        if (rp.ok && rp.messages && rp.messages[0]) pai = rp.messages[0];
      }
      return { thread_ts: m.thread_ts, texto: (pai.text || "").slice(0, 200), user: pai.user };
    } catch (e) {
      return null;
    }
  }

  // Nome legível de uma conversa: "#canal", "@Pessoa" (DM) ou "grupo: a, b".
  async function channelName(channel) {
    if (chanCache[channel]) return chanCache[channel];
    let out = channel;
    try {
      const r = await api("conversations.info", { channel });
      const c = r.ok && r.channel;
      if (c) {
        if (c.is_im && c.user) out = "@" + (await resolveUsers([c.user]))[0];
        else if (c.is_mpim) out = mpimLabel(c.name || "");
        else if (c.name) out = "#" + c.name;
      }
    } catch (e) {}
    if (out !== channel) chanCache[channel] = out;
    return out;
  }
  function mpimLabel(name) {
    // mpdm-ana--rui--lucas-1  ->  grupo: ana, rui, lucas   (grupo com nome próprio fica com o nome)
    if (name && !/^mpdm-/.test(name)) return name;
    const p = name.replace(/^mpdm-/, "").replace(/-\d+$/, "").split("--").filter(Boolean);
    return p.length ? "grupo: " + p.join(", ") : "grupo";
  }

  // mensagens que me marcaram (fora das conversas acompanhadas também)
  async function mentions(oldestTs, quantas, uid) {
    const cfg = meCache || (meCache = readConfig());
    try {
      const r = await api("search.messages", {
        query: `<@${uid || cfg.userId}>`,
        count: quantas || 20,
        sort: "timestamp",
        sort_dir: "desc",
      });
      if (r.ok === false) return { ok: false, error: r.error };
      const matches = (r.messages && r.messages.matches) || [];
      const out = [];
      const old = parseFloat(oldestTs || 0);
      for (const x of matches) {
        if (old && parseFloat(x.ts) <= old) continue;
        const ch = x.channel || {};
        let label = ch.name ? "#" + ch.name : ch.id;
        if (ch.is_im || /^D/.test(ch.id || "")) {
          const who = /^U[A-Z0-9]+$/.test(ch.name || "") ? ch.name : x.user;
          label = "@" + (await resolveUsers([who]))[0];
        } else if (ch.is_mpim) label = mpimLabel(ch.name || "");
        const tm = /[?&]thread_ts=([\d.]+)/.exec(x.permalink || "");
        out.push({
          ts: x.ts,
          user: x.user,
          userName: (await resolveUsers([x.user]))[0],
          avatar: avatarCache[x.user] || null,
          text: x.text,
          channel: ch.id,
          channelName: label,
          dm: !!(ch.is_im || /^D/.test(ch.id || "")),
          thread_ts: tm ? tm[1] : null,
          permalink: x.permalink || permalink(ch.id, x.ts),
        });
      }
      return { ok: true, matches: out };
    } catch (e) {
      return { ok: false, error: String(e) };
    }
  }

  // Suas conversas, da mais recente para a mais antiga, com não lidas e
  // menções (client.counts é o que a própria barra lateral do Slack usa).
  let convCache = null, convAt = 0;
  async function recentes(limite) {
    const cc = await api("client.counts", { thread_count_by_channel: "true" });
    if (!cc.ok) return { ok: false, error: cc.error };
    if (!convCache || Date.now() - convAt > 10 * 60 * 1000) {
      const mapa = {};
      let cursor = "";
      for (let i = 0; i < 5; i++) {
        const r = await api("users.conversations", {
          types: "public_channel,private_channel,mpim,im", limit: 200,
          exclude_archived: "true", cursor: cursor || null,
        });
        if (!r.ok) break;
        for (const c of r.channels || []) mapa[c.id] = c;
        cursor = r.response_metadata && r.response_metadata.next_cursor;
        if (!cursor) break;
      }
      convCache = mapa; convAt = Date.now();
    }
    const todos = [].concat(cc.channels || [], cc.mpims || [], cc.ims || []);
    // canais em que você está mas que o client.counts não trouxe
    const vistos = new Set(todos.map((x) => x.id));
    for (const id in convCache) {
      const c = convCache[id];
      if (!vistos.has(id) && !c.is_im && !c.is_mpim && !c.is_archived) todos.push({ id, latest: null });
    }
    todos.sort((a, b) => parseFloat(b.latest || 0) - parseFloat(a.latest || 0));
    // muitos nomes de DM para descobrir: uma lista de pessoas resolve de uma vez
    const faltam = todos.filter((x) => { const c = convCache[x.id] || {}; return c.is_im && c.user && !userCache[c.user]; }).length;
    if (faltam > 8) { try { await usuarios(); } catch (e) {} }
    const out = [];
    for (const x of todos.slice(0, limite || 40)) {
      const c = convCache[x.id] || {};
      let label = c.name ? "#" + c.name : x.id, tipo = "canal", user = null;
      if (c.is_im || /^D/.test(x.id)) {
        tipo = "dm"; user = c.user || null;
        if (user === (meCache && meCache.userId)) label = "@você (notas)";
        else if (user) label = "@" + (await resolveUsers([user]))[0];
      } else if (c.is_mpim) { tipo = "grupo"; label = mpimLabel(c.name || ""); }
      else if (c.is_private) tipo = "privado";
      out.push({
        id: x.id, label, tipo, user, avatar: user ? avatarCache[user] || null : null,
        latest: x.latest || null, unread: !!x.has_unreads, mentions: x.mention_count || 0,
        nome: c.name || null, tema: ((c.topic || {}).value || "").slice(0, 140) || null,
      });
    }
    return { ok: true, conversas: out, threads: cc.threads || null };
  }

  // Manda uma mensagem sua (só quando você clica em Enviar no Fio).
  async function post(channel, text, threadTs) {
    const r = await api("chat.postMessage", {
      channel, text, thread_ts: threadTs || null, unfurl_links: "true",
    });
    return r.ok ? { ok: true, ts: r.ts } : { ok: false, error: r.error };
  }

  // As SUAS mensagens (busca "from:você"), da mais nova para a mais velha:
  // é com elas que o Fio aprende o seu jeito de escrever. Só leitura.
  async function meusTextos(paginas) {
    const cfg = meCache || (meCache = readConfig());
    return textosDe(cfg.userId, paginas);
  }
  // As mensagens recentes de uma pessoa (a busca do Slack: só o que você pode ver).
  async function textosDe(uid, paginas) {
    const out = [];
    for (let p = 1; p <= (paginas || 6); p++) {
      const r = await api("search.messages", {
        query: `from:<@${uid}>`, count: 100, page: p, sort: "timestamp", sort_dir: "desc",
      });
      if (!r.ok) { if (!out.length) return { ok: false, error: r.error }; break; }
      for (const x of (r.messages && r.messages.matches) || []) {
        const ch = x.channel || {};
        const tm = /[?&]thread_ts=([\d.]+)/.exec(x.permalink || "");
        const dm = !!(ch.is_im || /^D/.test(ch.id || ""));
        let label = ch.name ? "#" + ch.name : ch.id;
        if (dm && /^U[A-Z0-9]+$/.test(ch.name || "")) label = "@" + (await resolveUsers([ch.name]))[0];
        else if (ch.is_mpim) label = mpimLabel(ch.name || "");
        out.push({
          ts: x.ts, user: x.user, text: textOf(x), channel: ch.id, label,
          tipo: dm ? "dm" : ch.is_mpim ? "grupo" : "canal",
          thread_ts: tm ? tm[1] : null,
          permalink: x.permalink || permalink(ch.id, x.ts),
        });
      }
      const pg = r.messages && r.messages.paging;
      if (!pg || p >= pg.pages) break;
    }
    return { ok: true, mensagens: out };
  }

  // Busca nas mensagens de todo o Slack (o mesmo que a busca do app; só o que você pode ver).
  async function buscar(q, pagina) {
    const r = await api("search.messages", { query: q, count: 30, page: pagina || 1, sort: "timestamp", sort_dir: "desc" });
    if (!r.ok) return { ok: false, error: r.error };
    const ms = (r.messages && r.messages.matches) || [];
    const out = [];
    for (const x of ms) {
      const ch = x.channel || {};
      const dm = !!(ch.is_im || /^D/.test(ch.id || ""));
      let label = ch.name ? "#" + ch.name : ch.id;
      if (dm && /^U[A-Z0-9]+$/.test(ch.name || "")) label = "@" + (await resolveUsers([ch.name]))[0];
      else if (ch.is_mpim) label = mpimLabel(ch.name || "");
      const tm = /[?&]thread_ts=([\d.]+)/.exec(x.permalink || "");
      out.push({
        ts: x.ts, user: x.user, userName: (await resolveUsers([x.user]))[0], avatar: avatarCache[x.user] || null,
        text: textOf(x), channel: ch.id, label, tipo: dm ? "dm" : ch.is_mpim ? "grupo" : "canal",
        thread_ts: tm ? tm[1] : null, permalink: x.permalink || permalink(ch.id, x.ts),
      });
    }
    const pg = (r.messages && r.messages.paging) || {};
    return { ok: true, itens: out, total: (r.messages && r.messages.total) || out.length, pagina: pg.page || 1, paginas: pg.pages || 1 };
  }

  // Mensagens agendadas (o mesmo "Agendar mensagem" do Slack).
  async function agendar(channel, text, postAt, threadTs) {
    const r = await api("chat.scheduleMessage", { channel, text, post_at: String(Math.round(postAt)), thread_ts: threadTs || null });
    return r.ok ? { ok: true, id: r.scheduled_message_id, post_at: r.post_at } : { ok: false, error: r.error };
  }
  async function agendadas() {
    const r = await api("chat.scheduledMessages.list", { limit: 100 });
    if (!r.ok) return { ok: false, error: r.error };
    return { ok: true, itens: (r.scheduled_messages || []).map((x) => ({
      id: x.id, channel: x.channel_id, post_at: x.post_at, text: x.text || "", thread_ts: x.thread_ts || null })) };
  }
  async function desagendar(channel, id) {
    const r = await api("chat.deleteScheduledMessage", { channel, scheduled_message_id: id });
    return r.ok ? { ok: true } : { ok: false, error: r.error };
  }

  // A última mensagem de cada conversa, numa consulta só (a mesma que a barra
  // lateral do Slack usa): o Fio só relê as conversas acompanhadas que mudaram.
  async function ultimas() {
    const cc = await api("client.counts", {});
    if (!cc.ok) return { ok: false, error: cc.error };
    const out = {};
    for (const x of [...(cc.channels || []), ...(cc.ims || []), ...(cc.mpims || [])]) out[x.id] = x.latest || null;
    return { ok: true, ultimas: out };
  }

  // Quem é a pessoa agora: status do Slack ("Em reunião"), se está online, e-mail (para achar a agenda dela).
  // A DM com alguém (a mesma que o Slack abre ao clicar na pessoa): só devolve o id, não escreve nada
  async function dmCom(uid) {
    const r = await api("conversations.open", { users: uid, return_im: true });
    if (!r.ok) return { ok: false, error: r.error };
    return { ok: true, channel: (r.channel || {}).id };
  }

  async function pessoa(uid) {
    const r = await api("users.info", { user: uid });
    if (!r.ok) return { ok: false, error: r.error };
    const u = r.user || {}, p = u.profile || {};
    let presenca = null;
    try { const q = await api("users.getPresence", { user: uid }); if (q.ok) presenca = q.presence; } catch (e) {}
    const nome = u.real_name || p.real_name || p.display_name || u.name || uid;
    userCache[uid] = userCache[uid] || nome;
    return {
      ok: true, id: uid, nome, avatar: p.image_72 || p.image_48 || avatarCache[uid] || null,
      email: p.email || null, cargo: p.title || null, status: p.status_text || "",
      status_emoji: p.status_emoji || "", status_ate: p.status_expiration || 0, presenca,
    };
  }

  // Um pedaço de conversa (DM, canal ou thread), para o Fio ver quem falou por
  // último, se alguém está esperando você e se você já reagiu. Só leitura.
  // o Slack devolve vazio se o ts tiver mais de 6 casas decimais
  function tsSlack(t) {
    if (!t) return null;
    const x = String(t);
    return /^\d+(\.\d{1,6})?$/.test(x) ? x : Number(x).toFixed(6);
  }
  async function ler(channel, threadTs, oldestTs, limite) {
    const cfg = meCache || (meCache = readConfig());
    let brutas;
    if (threadTs) {
      const r = await api("conversations.replies", { channel, ts: threadTs, limit: Math.min(limite || 60, 200) });
      if (!r.ok) return { ok: false, error: r.error };
      brutas = r.messages || [];
    } else {
      const r = await api("conversations.history", { channel, oldest: tsSlack(oldestTs), limit: limite || 20 });
      if (!r.ok) return { ok: false, error: r.error };
      brutas = (r.messages || []).slice().reverse();
    }
    brutas = brutas.filter(useful);
    const out = await fmt(channel, brutas);
    out.forEach((m, i) => {
      const x = brutas[i];
      m.reagi = (x.reactions || []).some((r) => (r.users || []).includes(cfg.userId));
      m.bot = !!(x.bot_id || x.subtype === "bot_message") || x.user === "USLACKBOT";
      m.mencionaMe = (x.text || "").includes("<@" + cfg.userId + ">");
      m.raw = x.text || "";
    });
    return { ok: true, messages: out };
  }

  // A mensagem de outra pessoa logo antes da sua (o que você estava respondendo).
  async function anterior(channel, ts, threadTs) {
    const cfg = meCache || (meCache = readConfig());
    let lista = [];
    try {
      if (threadTs) {
        const r = await api("conversations.replies", { channel, ts: threadTs, latest: ts, inclusive: false, limit: 100 });
        lista = ((r.ok && r.messages) || []).filter((m) => parseFloat(m.ts) < parseFloat(ts)).reverse();
      } else {
        const r = await api("conversations.history", { channel, latest: ts, inclusive: false, limit: 6 });
        lista = (r.ok && r.messages) || [];
      }
    } catch (e) { return null; }
    const m = lista.find((m) => m.user && m.user !== cfg.userId && textOf(m));
    if (!m || parseFloat(ts) - parseFloat(m.ts) > 2 * 86400) return null;
    return { userName: (await resolveUsers([m.user]))[0], text: textOf(m), ts: m.ts };
  }

  async function pessoas(ids) {
    await resolveUsers(ids);
    const out = {};
    for (const id of ids) out[id] = { nome: userCache[id] || id, avatar: avatarCache[id] || null };
    return out;
  }

  // ---- a fila de "acompanhar isto" ----
  function enqueue(channel, ts, hint) {
    if (!channel) {
      toast("Não consegui identificar esta conversa");
      return;
    }
    pending.push({ channel, ts, hint, at: Date.now() });
    toast("Acompanhando esta conversa com o Claude");
  }
  function drainPending() {
    return pending.splice(0, pending.length);
  }

  // canal da mensagem (ou o canal aberto agora)
  function channelOf(el) {
    const a = el.closest("[data-msg-channel-id]");
    if (a) return a.getAttribute("data-msg-channel-id");
    const b = el.closest("[data-qa-channel-id]");
    if (b) return b.getAttribute("data-qa-channel-id");
    // listas (DMs, atividade): o item da lista carrega o id da conversa
    const it = el.closest("[data-item-key]");
    if (it && ID_RE.test(it.getAttribute("data-item-key"))) return it.getAttribute("data-item-key");
    const m = location.pathname.match(/\/client\/[^/]+\/([CDG][A-Z0-9]+)/);
    if (m) return m[1];
    return null;
  }
  function tsOf(el) {
    const c = el.closest("[data-msg-ts], [data-qa-ts], [data-ts]");
    if (c) return c.getAttribute("data-msg-ts") || c.getAttribute("data-qa-ts") || c.getAttribute("data-ts");
    const it = el.closest("[data-item-key]");
    const k = it && it.getAttribute("data-item-key");
    return k && /^\d{10}\.\d{6}$/.test(k) ? k : null;
  }

  // ---- botão ao passar o mouse na mensagem ----
  const BTN = "fio-follow-btn";
  function addButton(msg) {
    try {
      // não duplicar dentro de mensagens aninhadas
      if (msg.parentElement && msg.parentElement.closest(MSG_SEL)) return;
      const old = msg.querySelector(":scope > ." + BTN);
      if (old && old.dataset.fioV === String(V)) return;
      if (old) old.remove(); // botão de uma versão anterior do Fio
      const b = document.createElement("button");
      b.className = BTN;
      b.type = "button";
      b.dataset.fioV = String(V);
      b.title = "Acompanhar com o Claude";
      b.setAttribute("aria-label", "Acompanhar com o Claude");
      b.textContent = "✦";
      if (getComputedStyle(msg).position === "static") msg.style.position = "relative";
      msg.setAttribute("data-fio-host", "");
      msg.appendChild(b);
    } catch (e) {}
  }

  function scan(root) {
    (root.querySelectorAll ? root.querySelectorAll(MSG_SEL) : []).forEach(addButton);
    if (root.matches && root.matches(MSG_SEL)) addButton(root);
  }

  function style() {
    if (document.getElementById("fio-style")) return;
    const s = document.createElement("style");
    s.id = "fio-style";
    s.textContent = `
      .${BTN}{position:absolute;right:10px;bottom:4px;z-index:40;width:22px;height:22px;
        padding:0;border:0;border-radius:6px;background:transparent;color:rgba(255,255,255,.55);
        font:14px/22px system-ui;cursor:pointer;opacity:0;transition:opacity .12s,color .12s}
      [data-fio-host]:hover > .${BTN}{opacity:1}
      .${BTN}:hover{color:#fff;background:rgba(255,255,255,.08)}
      .fio-menu-item{padding:6px 24px;cursor:pointer;font:15px system-ui}
      .fio-menu-item:hover{background:rgba(255,255,255,.1)}
      .fio-toast{position:fixed;bottom:18px;left:50%;transform:translateX(-50%);z-index:99999;
        background:rgba(20,20,20,.96);color:#eee;padding:9px 16px;border-radius:10px;
        font:14px system-ui;transition:opacity .3s}`;
    (document.head || document.documentElement).appendChild(s);
  }

  // Cliques tratados num só ouvinte, na fase de captura: pega também botões de
  // uma versão anterior do Fio ainda na página, e só a versão atual responde.
  let lastRight = { channel: null, ts: null };
  function onClick(ev) {
    if (window.__FIO !== API) return;
    const t = ev.target && ev.target.closest && ev.target.closest("." + BTN + ", .fio-menu-item");
    if (!t) return;
    ev.stopImmediatePropagation();
    ev.preventDefault();
    if (t.classList.contains(BTN)) {
      const msg = t.closest(MSG_SEL) || t.parentElement;
      enqueue(channelOf(msg), tsOf(msg), "botao");
    } else {
      enqueue(lastRight.channel, lastRight.ts, "menu");
      try { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); } catch (e) {}
    }
  }
  function onContext(ev) {
    if (window.__FIO !== API) return;
    const msg = ev.target.closest && ev.target.closest(MSG_SEL);
    lastRight = msg ? { channel: channelOf(msg), ts: tsOf(msg) } : { channel: null, ts: null };
  }

  function addMenuItem(menu) {
    try {
      const old = menu.querySelector(".fio-menu-item");
      if (old && old.dataset.fioV === String(V)) return;
      if (old) old.remove();
      const item = document.createElement("div");
      item.className = "fio-menu-item";
      item.dataset.fioV = String(V);
      item.setAttribute("role", "menuitem");
      item.textContent = "✦  Acompanhar com o Claude";
      menu.insertBefore(item, menu.firstChild);
    } catch (e) {}
  }

  function start() {
    style();
    try { scan(document); } catch (e) {}
    const obs = new MutationObserver((muts) => {
      if (window.__FIO !== API) return obs.disconnect();
      for (const mu of muts)
        for (const n of mu.addedNodes) {
          if (n.nodeType !== 1) continue;
          scan(n);
          // menu de botão direito do Slack: entra como primeiro item
          const menu = n.matches && n.matches("[role='menu']") ? n
            : n.querySelector && n.querySelector("[role='menu']");
          if (menu && lastRight.channel) addMenuItem(menu);
        }
    });
    obs.observe(document.documentElement, { childList: true, subtree: true });
    document.addEventListener("click", onClick, true);
    document.addEventListener("contextmenu", onContext, true);
  }

  // ---- aviso discreto na própria página ----
  function toast(txt) {
    try {
      const t = document.createElement("div");
      t.className = "fio-toast";
      t.textContent = "✦ " + txt;
      document.body.appendChild(t);
      setTimeout(() => (t.style.opacity = 0), 1800);
      setTimeout(() => t.remove(), 2200);
    } catch (e) {}
  }


  // ======================================================================
  // chat completo (v9): qualquer conversa, com arquivos, reações e threads
  // ======================================================================
  // <@U123> vira <@U123|Nome> (e <#C1> vira <#C1|canal>): a janela desenha a menção com o nome
  function rotular(t) {
    return String(t || "")
      .replace(/<@([UW][A-Z0-9]+)(?:\|[^>]*)?>/g, (_, id) => "<@" + id + "|" + (userCache[id] || id) + ">")
      .replace(/<#([CG][A-Z0-9]+)(?:\|([^>]*))?>/g, (_, id, n) =>
        "<#" + id + "|" + (n || String(chanCache[id] || "").replace(/^#/, "") || "canal") + ">");
  }
  function arquivoInfo(f) {
    if (!f || f.mode === "tombstone" || f.mode === "hidden_by_limit")
      return { id: (f && f.id) || null, oculto: true, nome: "arquivo indisponível" };
    const thumb = f.thumb_480 || f.thumb_360 || f.thumb_160 || null;
    const img = /^image\//.test(f.mimetype || "") && !!thumb;
    return {
      id: f.id, nome: f.title || f.name || "arquivo", arquivo: f.name || null, tipo: (f.filetype || "").toLowerCase(),
      mime: f.mimetype || "", tamanho: f.size || 0, imagem: img, thumb: img ? thumb : null,
      largura: f.thumb_480_w || f.thumb_360_w || f.original_w || null,
      altura: f.thumb_480_h || f.thumb_360_h || f.original_h || null,
      url: f.url_private_download || f.url_private || null, permalink: f.permalink || null,
    };
  }
  const SISTEMA = {
    channel_join: "entrou no canal", group_join: "entrou no canal", channel_leave: "saiu do canal",
    group_leave: "saiu do canal", channel_topic: "mudou o tema", channel_purpose: "mudou a descrição",
    channel_name: "mudou o nome do canal", pinned_item: "fixou uma mensagem", channel_archive: "arquivou o canal",
  };
  async function fmtChat(brutas) {
    const cfg = meCache || (meCache = readConfig());
    const ids = new Set();
    for (const x of brutas) {
      if (x.user) ids.add(x.user);
      for (const u of x.reply_users || []) ids.add(u);
      for (const r of x.reactions || []) for (const u of (r.users || []).slice(0, 6)) ids.add(u);
      for (const mm of String(x.text || "").matchAll(/<@([UW][A-Z0-9]+)/g)) ids.add(mm[1]);
    }
    await resolveUsers([...ids]);
    return brutas.map((x) => {
      const bp = x.bot_profile || {};
      const bot = !!(x.bot_id || x.subtype === "bot_message");
      const nomeBot = x.username || bp.name || "app";
      const anonimo = bot && !x.user;
      const base = {
        ts: x.ts, user: x.user || null,
        userName: anonimo ? nomeBot : (userCache[x.user] || nomeBot),
        avatar: anonimo ? ((bp.icons || {}).image_72 || (x.icons || {}).image_72 || null) : (avatarCache[x.user] || null),
        eu: !!(cfg.userId && x.user === cfg.userId), bot,
      };
      if (SISTEMA[x.subtype]) return { ...base, sistema: SISTEMA[x.subtype], text: "" };
      if (x.subtype === "tombstone" || x.subtype === "message_deleted")
        return { ...base, sistema: "mensagem apagada", text: "", respostas: x.reply_count || 0, thread_ts: x.thread_ts || null };
      return {
        ...base,
        text: rotular(x.text || ""),
        anexos: (x.attachments || []).map((a) => ({
          titulo: a.title || a.author_name || null, texto: rotular(a.text || a.fallback || ""),
          link: a.title_link || a.from_url || null, servico: a.service_name || null,
          imagem: a.thumb_url || null,
        })).filter((a) => a.titulo || a.texto),
        arquivos: (x.files || []).map(arquivoInfo),
        reacoes: (x.reactions || []).map((r) => ({
          nome: r.name, n: r.count || (r.users || []).length, eu: (r.users || []).includes(cfg.userId),
          quem: (r.users || []).slice(0, 6).map((u) => userCache[u] || u),
        })),
        editada: !!x.edited, thread_ts: x.thread_ts || null, respostas: x.reply_count || 0,
        quemRespondeu: (x.reply_users || []).slice(0, 4).map((u) => ({ nome: userCache[u] || u, avatar: avatarCache[u] || null })),
        ultimaResposta: x.latest_reply || null, broadcast: x.subtype === "thread_broadcast",
      };
    });
  }
  // Uma conversa (ou uma thread) para o chat do Fio. Só leitura.
  //  - sem antesDe: as últimas `limite` mensagens (e o "sobre" da conversa)
  //  - com antesDe: as anteriores (rolar para cima)
  async function chat(channel, threadTs, limite, antesDe, leve) {
    let brutas, mais = false, info = null;
    if (threadTs) {
      const r = await api("conversations.replies", { channel, ts: threadTs, limit: 200 });
      if (!r.ok) return { ok: false, error: r.error };
      brutas = r.messages || [];
      mais = !!r.has_more;
    } else {
      const r = await api("conversations.history", {
        channel, limit: limite || 50, latest: tsSlack(antesDe), inclusive: antesDe ? "false" : null,
      });
      if (!r.ok) return { ok: false, error: r.error };
      brutas = (r.messages || []).slice().reverse();
      mais = !!r.has_more;
      if (!antesDe && !leve) {
        try { const i = await api("conversations.info", { channel }); if (i.ok) info = i.channel; } catch (e) {}
      }
    }
    brutas = brutas.filter((x) => x && x.type === "message" &&
      !["message_changed", "message_replied", "bot_add", "bot_remove"].includes(x.subtype));
    const mensagens = await fmtChat(brutas);
    let sobre = null;
    if (info) {
      let pessoa = null;
      if (info.is_im && info.user) pessoa = { id: info.user, nome: (await resolveUsers([info.user]))[0], avatar: avatarCache[info.user] || null };
      sobre = {
        tema: rotular((info.topic || {}).value || ""), descricao: rotular((info.purpose || {}).value || ""),
        membros: info.num_members || null, lido: info.last_read || null, arquivado: !!info.is_archived,
        privado: !!info.is_private, dm: !!info.is_im, grupo: !!info.is_mpim, criado: info.created || null, pessoa,
      };
    }
    return { ok: true, channel, thread_ts: threadTs || null, mensagens, mais, sobre };
  }
  async function reagir(channel, ts, nome, tirar) {
    const r = await api(tirar ? "reactions.remove" : "reactions.add", { channel, timestamp: ts, name: nome });
    if (r.ok || r.error === "already_reacted" || r.error === "no_reaction") return { ok: true };
    return { ok: false, error: r.error };
  }
  async function editar(channel, ts, texto) {
    const r = await api("chat.update", { channel, ts, text: texto });
    return r.ok ? { ok: true } : { ok: false, error: r.error };
  }
  async function apagar(channel, ts) {
    const r = await api("chat.delete", { channel, ts });
    return r.ok ? { ok: true } : { ok: false, error: r.error };
  }
  async function marcarLida(channel, ts) {
    const r = await api("conversations.mark", { channel, ts });
    return r.ok ? { ok: true } : { ok: false, error: r.error };
  }
  // miniatura de imagem (arquivos do Slack só abrem com a sua sessão): vira data URL
  async function imagem(url, maxBytes) {
    try {
      const r = await fetch(url, { credentials: "include" });
      if (!r.ok) return { ok: false, error: "http " + r.status };
      const b = await r.blob();
      if (b.size > (maxBytes || 3e6)) return { ok: false, error: "grande" };
      const d = await new Promise((ok, erro) => {
        const fr = new FileReader(); fr.onload = () => ok(fr.result); fr.onerror = erro; fr.readAsDataURL(b);
      });
      return { ok: true, dataUrl: d };
    } catch (e) {
      return { ok: false, error: String(e).slice(0, 120) };
    }
  }
  // envio de arquivos: endereço de envio por arquivo, bytes (de preferência direto do app), concluir
  async function upPedir(nome, tamanho) {
    const r = await api("files.getUploadURLExternal", { filename: nome, length: String(tamanho) });
    return r.ok ? { ok: true, url: r.upload_url, id: r.file_id } : { ok: false, error: r.error };
  }
  async function upConcluir(arquivos, channel, threadTs, texto) {
    const r = await api("files.completeUploadExternal", {
      files: JSON.stringify(arquivos), channel_id: channel, thread_ts: threadTs || null,
      initial_comment: texto || null,
    });
    return r.ok ? { ok: true } : { ok: false, error: r.error };
  }
  const upPartes = {};
  function upParte(id, b64) { (upPartes[id] = upPartes[id] || []).push(b64); return upPartes[id].length; }
  async function upSubir(id, url, mime) {
    const partes = upPartes[id] || [];
    delete upPartes[id];
    const bytes = partes.map((p) => Uint8Array.from(atob(p), (c) => c.charCodeAt(0)));
    try {
      const r = await fetch(url, { method: "POST", body: new Blob(bytes, { type: mime || "application/octet-stream" }),
                                   credentials: "include" });
      return { ok: r.ok, status: r.status };
    } catch (e) {
      return { ok: false, error: String(e).slice(0, 120) };
    }
  }
  // as seções da sua barra lateral do Slack, na ordem em que aparecem lá
  async function secoes() {
    const r = await api("users.channelSections.list", {});
    if (!r.ok) return { ok: false, error: r.error };
    const lista = (r.channel_sections || []).map((s) => ({
      id: s.channel_section_id, nome: s.name || "", tipo: s.type, emoji: s.emoji || null,
      ids: (s.channel_ids_page && s.channel_ids_page.channel_ids) || [], prox: s.next_channel_section_id || null,
    }));
    const porId = {}; lista.forEach((s) => (porId[s.id] = s));
    const alvos = new Set(lista.map((s) => s.prox).filter(Boolean));
    let cab = lista.find((s) => !alvos.has(s.id));
    const ord = [], vis = new Set();
    while (cab && !vis.has(cab.id)) { ord.push(cab); vis.add(cab.id); cab = porId[cab.prox]; }
    for (const s of lista) if (!vis.has(s.id)) ord.push(s);
    return { ok: true, secoes: ord.map(({ prox, ...s }) => s) };
  }
  // pessoas do espaço (para @menção ao escrever)
  let usersCache = null, usersAt = 0;
  async function usuarios() {
    if (usersCache && Date.now() - usersAt < 3600e3) return { ok: true, usuarios: usersCache };
    const out = [];
    let cursor = "";
    for (let i = 0; i < 10; i++) {
      const r = await api("users.list", { limit: 200, cursor: cursor || null });
      if (!r.ok) break;
      for (const u of r.members || []) {
        const p = u.profile || {};
        const nome = u.real_name || p.real_name || p.display_name || u.name || u.id;
        if (!userCache[u.id]) userCache[u.id] = nome;
        if (!avatarCache[u.id]) avatarCache[u.id] = p.image_72 || p.image_48 || null;
        if (u.deleted || u.is_bot || u.id === "USLACKBOT") continue;
        out.push({ id: u.id, nome, apelido: p.display_name || u.name || "", avatar: p.image_48 || p.image_72 || null });
      }
      cursor = r.response_metadata && r.response_metadata.next_cursor;
      if (!cursor) break;
    }
    usersCache = out; usersAt = Date.now();
    return { ok: true, usuarios: out };
  }
  // emojis próprios do espaço: nome -> endereço da imagem (ou "alias:outro")
  async function emojis() {
    const r = await api("emoji.list", {});
    return r.ok ? { ok: true, emoji: r.emoji || {} } : { ok: false, error: r.error };
  }

  // mapeia ids -> nomes (para trocar <@U...> no texto)
  async function names(ids) {
    const r = await resolveUsers(ids);
    const map = {};
    ids.forEach((id, i) => (map[id] = r[i]));
    return map;
  }

  const API = {
    v: V, me, history, threadOf, mentions, channelName, drainPending, names,
    recentes, post, pessoas, meusTextos, textosDe, anterior, ler, ultimas, pessoa, dmCom,
    buscar, agendar, agendadas, desagendar,
    chat, reagir, editar, apagar, marcarLida, imagem, upPedir, upConcluir, upParte, upSubir,
    secoes, usuarios, emojis,
    _enqueue: enqueue, // para testes
    _alvo: (el) => ({ channel: channelOf(el), ts: tsOf(el) }), // diagnóstico
  };
  window.__FIO = API;
  try { start(); } catch (e) {}
})();
