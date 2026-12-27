/* ARTH AI Web - core brain: settings, Claude call, planning, task list. */
(function (global) {
  'use strict';

  const store = {
    get(k, d) {
      try {
        const v = global.localStorage.getItem('arth.' + k);
        return v === null ? d : JSON.parse(v);
      } catch (e) { return d; }
    },
    set(k, v) {
      try { global.localStorage.setItem('arth.' + k, JSON.stringify(v)); } catch (e) { /* ignore */ }
    }
  };

  const DEFAULTS = { apiKey: '', model: 'claude-haiku-5-5', lang: 'hi-IN', speak: true };
  const FINAL = ['COMPLETED', 'FAILED', 'CANCELLED'];

  const Arth = {
    agents: [],
    plannedAgents: ['Camera', 'Photography', 'Video Editing', 'Image Generation', 'Trading Terminal',
      'Coding', 'Excel / Data', 'Business', 'Social Media', 'Travel', 'Research', 'Education',
      'File Manager', 'Personal Assistant'],
    chat: [],
    tasks: store.get('tasks', []),
    history: [],
    nextId: Date.now(),
    onChange: function () {},
    settings: {
      get(k) { return store.get('s.' + k, DEFAULTS[k]); },
      set(k, v) { store.set('s.' + k, v); }
    }
  };

  // Tasks left unfinished from an earlier visit are closed.
  Arth.tasks.forEach(function (t) { if (FINAL.indexOf(t.status) < 0) t.status = 'CANCELLED'; });

  Arth.registerAgent = function (agent) { Arth.agents.push(agent); };

  Arth.findAction = function (type) {
    for (const agent of Arth.agents) {
      if (agent.actions && Object.prototype.hasOwnProperty.call(agent.actions, type)) {
        return { agent: agent, def: agent.actions[type] };
      }
    }
    return null;
  };

  Arth.addChat = function (from, text, buttons) {
    Arth.chat.push({ from: from, text: text, buttons: buttons || null });
    Arth.onChange();
  };

  Arth.newTask = function (command) {
    const t = { id: Arth.nextId++, command: command, status: 'PENDING', result: '' };
    Arth.tasks.unshift(t);
    Arth.tasks = Arth.tasks.slice(0, 30);
    store.set('tasks', Arth.tasks);
    Arth.onChange();
    return t;
  };

  Arth.setStatus = function (id, status, result) {
    Arth.tasks.forEach(function (t) {
      if (t.id === id) { t.status = status; if (result !== undefined) t.result = result; }
    });
    store.set('tasks', Arth.tasks);
    Arth.onChange();
  };

  function pad(n) { return String(n).padStart(2, '0'); }
  Arth.localIso = function (d) {
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) +
      'T' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  };

  Arth.systemPrompt = function () {
    const specs = Arth.agents.map(function (a) { return a.spec; }).join('\n');
    const notes = Arth.agents.map(function (a) { return a.notes || ''; }).filter(Boolean).join('\n');
    return [
      "You are ARTH AI CORE, the brain of a personal assistant web app on the user's Android phone.",
      'The user speaks Hindi, English or Hinglish. Voice recognition can be wrong: if a command is unclear or you are not sure, ask the user to repeat it and return no actions.',
      '',
      'Reply with ONE JSON object only (no markdown, no extra text):',
      '{"reply": "<short reply>", "actions": [ {"type": "...", ...params} ]}',
      '',
      'Rules:',
      '- "reply" is spoken aloud: 1-2 short sentences. Use Devanagari Hindi if the user spoke Hindi or Hinglish, English if the user spoke English.',
      '- Use only the action types listed below. Never invent phone numbers or contacts. If a needed detail (like a phone number) is missing, ask for it in "reply" and return an empty actions list.',
      '- Say what you are going to do. Never claim it is already finished; the user must approve and the app runs the actions.',
      '- Never handle payments, passwords, OTPs or banking.',
      '- For normal questions or chat, answer in "reply" with an empty actions list.',
      notes,
      '',
      'Current local date and time: ' + Arth.localIso(new Date()) + '. Use it to work out words like "kal" or "subah 7 baje", and write datetime values as YYYY-MM-DDTHH:MM.',
      '',
      'Available actions:',
      specs
    ].join('\n');
  };

  Arth.askClaude = async function (system, messages, maxTokens) {
    const key = Arth.settings.get('apiKey');
    if (!key) throw new Error('Claude API key नहीं डाली है। Settings में डालिए।');
    const res = await global.fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': key,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true'
      },
      body: JSON.stringify({
        model: Arth.settings.get('model') || DEFAULTS.model,
        max_tokens: maxTokens || 1024,
        system: system,
        messages: messages
      })
    });
    if (!res.ok) {
      const body = await res.text();
      throw new Error('Claude API ' + res.status + ': ' + body.slice(0, 300));
    }
    const data = await res.json();
    return (data.content || []).filter(function (b) { return b.type === 'text'; })
      .map(function (b) { return b.text; }).join('');
  };

  Arth.parsePlan = function (raw) {
    const s = raw.indexOf('{'), e = raw.lastIndexOf('}');
    if (s < 0 || e <= s) return { reply: raw.trim(), actions: [] };
    try {
      const o = JSON.parse(raw.slice(s, e + 1));
      const actions = (Array.isArray(o.actions) ? o.actions : [])
        .filter(function (a) { return a && typeof a.type === 'string'; })
        .map(function (a) {
          const params = {};
          Object.keys(a).forEach(function (k) { if (k !== 'type') params[k] = String(a[k]); });
          return { type: a.type, params: params };
        });
      return { reply: String(o.reply || ''), actions: actions };
    } catch (err) {
      return { reply: raw.trim(), actions: [] };
    }
  };

  /** Understand a command with Claude. Does NOT run anything: the user must approve first. */
  Arth.plan = async function (text) {
    text = String(text || '').trim();
    if (!text) return null;
    Arth.addChat('user', text);
    const task = Arth.newTask(text);
    Arth.setStatus(task.id, 'PLANNING');
    try {
      const msgs = Arth.history.concat([{ role: 'user', content: text }]);
      const raw = await Arth.askClaude(Arth.systemPrompt(), msgs);
      Arth.history.push({ role: 'user', content: text }, { role: 'assistant', content: raw });
      while (Arth.history.length > 12) Arth.history.splice(0, 2);
      const plan = Arth.parsePlan(raw);
      plan.taskId = task.id;
      Arth.addChat('arth', plan.reply);
      if (plan.actions.length) Arth.setStatus(task.id, 'WAITING_APPROVAL');
      else Arth.setStatus(task.id, 'COMPLETED', 'सिर्फ़ जवाब');
      return plan;
    } catch (err) {
      Arth.setStatus(task.id, 'FAILED', err.message);
      Arth.addChat('sys', '❌ ' + err.message);
      return { reply: 'माफ़ कीजिए, कुछ गड़बड़ हुई।', actions: [], taskId: task.id, error: true };
    }
  };

  Arth.cancelPlan = function (plan) {
    Arth.setStatus(plan.taskId, 'CANCELLED');
    Arth.addChat('sys', '🚫 रद्द कर दिया।');
  };

  Arth.navigate = function (nav) {
    if (nav.kind === 'blank') global.open(nav.url, '_blank');
    else global.location.href = nav.url;
  };

  /**
   * Runs the approved actions. MUST be called straight from the user's tap on "हाँ"
   * (the browser only lets a page open other apps right after a tap).
   * Only the first app-opening action can run; the rest become buttons in the chat.
   */
  Arth.execute = function (plan, ui) {
    Arth.setStatus(plan.taskId, 'RUNNING');
    const done = [], failed = [], extra = [];
    let navUsed = false;
    plan.actions.forEach(function (a) {
      const found = Arth.findAction(a.type);
      if (!found) { failed.push('अज्ञात काम: ' + a.type); return; }
      try {
        const r = found.def.run(a.params, ui || {});
        if (r.nav) {
          if (!navUsed) { navUsed = true; Arth.navigate(r.nav); done.push(r.text); }
          else extra.push({ label: r.text, nav: r.nav });
        } else {
          done.push(r.text);
        }
      } catch (err) {
        failed.push(a.type + ': ' + err.message);
      }
    });
    Arth.setStatus(plan.taskId, failed.length ? 'FAILED' : 'COMPLETED',
      done.concat(failed).concat(extra.map(function (x) { return 'बाकी: ' + x.label; })).join('; '));
    if (done.length) Arth.addChat('sys', '✅ ' + done.join('; '));
    if (failed.length) Arth.addChat('sys', '❌ ' + failed.join('; '));
    if (extra.length) {
      Arth.addChat('sys', 'ब्राउज़र एक बार में एक ही ऐप खोलने देता है। बाकी काम इन बटन से कीजिए:',
        extra.map(function (x) { return { label: '▶ ' + x.label, nav: x.nav }; }));
    }
    return { done: done, failed: failed, extra: extra };
  };

  const latin = /(?:\b(?:hey|hay|hi|hello|he)\s+)?\barth\b/i;
  const deva = /(?:(?:हे|हेय|हैलो|हेलो|हाय)\s*)?(?:अर्थ|आर्थ|अरथ)/;
  /** null = wake word not heard; "" = only "Hey Arth"; otherwise the command after it. */
  Arth.extractWake = function (text) {
    const found = [latin.exec(text), deva.exec(text)].filter(Boolean);
    if (!found.length) return null;
    found.sort(function (a, b) { return a.index - b.index; });
    const m = found[0];
    return text.slice(m.index + m[0].length).replace(/^[\s,.!?।]+|[\s,.!?।]+$/g, '');
  };

  global.Arth = Arth;
})(typeof window !== 'undefined' ? window : globalThis);
