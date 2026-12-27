/* ARTH AI Web - screen, voice and buttons. */
(function () {
  'use strict';
  const Arth = window.Arth;
  const $ = function (id) { return document.getElementById(id); };
  const sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  const IDLE = 'ऑर्ब दबाकर बोलिए';

  let hf = false;          // hands-free ("Hey Arth") mode
  let lastErr = null;
  let busy = false;
  let currentPlan = null;
  let deferredInstall = null;
  let audioCtx = null;

  function toast(msg) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { t.classList.remove('show'); }, 3500);
  }
  function setStatus(msg) { $('status').textContent = msg; }

  /* ---------- tabs ---------- */
  function showTab(name) {
    document.querySelectorAll('.tab').forEach(function (s) { s.classList.toggle('active', s.id === 'tab-' + name); });
    document.querySelectorAll('#nav button').forEach(function (b) { b.classList.toggle('active', b.dataset.tab === name); });
  }
  document.querySelectorAll('#nav button').forEach(function (b) {
    b.addEventListener('click', function () { showTab(b.dataset.tab); });
  });

  /* ---------- rendering ---------- */
  function renderChat() {
    const log = $('chatLog');
    log.textContent = '';
    Arth.chat.forEach(function (m) {
      const d = document.createElement('div');
      d.className = 'msg ' + m.from;
      d.textContent = m.text;
      if (m.buttons) {
        m.buttons.forEach(function (b) {
          const btn = document.createElement('button');
          btn.className = 'chip';
          btn.textContent = b.label;
          btn.addEventListener('click', function () { Arth.navigate(b.nav); });
          d.appendChild(document.createElement('br'));
          d.appendChild(btn);
        });
      }
      log.appendChild(d);
    });
    log.scrollTop = log.scrollHeight;
    const lastArth = Arth.chat.slice().reverse().find(function (m) { return m.from === 'arth'; });
    $('lastReply').textContent = lastArth ? lastArth.text : '';
  }

  function renderTasks() {
    const box = $('taskList');
    box.textContent = '';
    if (!Arth.tasks.length) { box.textContent = 'अभी कोई टास्क नहीं'; return; }
    Arth.tasks.forEach(function (t) {
      const d = document.createElement('div');
      d.className = 'card task';
      const a = document.createElement('b'); a.textContent = t.command;
      const s = document.createElement('div'); s.className = 'st ' + t.status; s.textContent = t.status;
      d.appendChild(a); d.appendChild(s);
      if (t.result) { const r = document.createElement('small'); r.textContent = t.result; d.appendChild(r); }
      box.appendChild(d);
    });
  }

  function renderAgents() {
    const box = $('agentsCard');
    box.textContent = '';
    const h = document.createElement('b'); h.textContent = 'Agents'; box.appendChild(h);
    Arth.agents.forEach(function (a) {
      const p = document.createElement('div'); p.textContent = '• ' + a.name + ' — ' + a.status; box.appendChild(p);
    });
    Arth.plannedAgents.forEach(function (n) {
      const p = document.createElement('div'); p.className = 'dim'; p.textContent = '• ' + n + ' — NOT IMPLEMENTED'; box.appendChild(p);
    });
  }

  Arth.onChange = function () { renderChat(); renderTasks(); };

  /* ---------- voice ---------- */
  function errText(e) {
    if (e === 'not-allowed' || e === 'service-not-allowed') return 'माइक की अनुमति दीजिए (Chrome में 🔒 → Permissions)';
    if (e === 'no-speech') return 'कुछ सुनाई नहीं दिया';
    if (e === 'network') return 'इंटरनेट जाँचिए (आवाज़ पहचान को नेट चाहिए)';
    return 'सुन नहीं पाया, फिर बोलिए';
  }

  function listenOnce() {
    return new Promise(function (resolve) {
      const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!SR) { lastErr = 'unsupported'; toast('इस ब्राउज़र में आवाज़ पहचान नहीं है। Android Chrome इस्तेमाल कीजिए।'); resolve(null); return; }
      lastErr = null;
      const r = new SR();
      r.lang = Arth.settings.get('lang');
      r.interimResults = false;
      r.continuous = false;
      r.maxAlternatives = 1;
      let got = null;
      r.onresult = function (e) { got = e.results[0][0].transcript; };
      r.onerror = function (e) { lastErr = e.error; };
      r.onend = function () { resolve(got); };
      try { r.start(); } catch (err) { lastErr = 'start-failed'; resolve(null); }
    });
  }

  function speakText(text) {
    return new Promise(function (resolve) {
      if (!Arth.settings.get('speak') || !('speechSynthesis' in window) || !text) { resolve(); return; }
      const u = new SpeechSynthesisUtterance(text);
      u.lang = /[\u0900-\u097F]/.test(text) ? 'hi-IN' : 'en-IN';
      u.onend = u.onerror = function () { resolve(); };
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(u);
    });
  }

  /* ---------- running a command ---------- */
  async function runCommand(text) {
    if (busy) { toast('पहला काम चल रहा है'); return; }
    busy = true;
    setStatus('सोच रहा हूँ…');
    try {
      const plan = await Arth.plan(text);
      if (!plan) return;
      let say = plan.reply;
      if (plan.actions.length) { askApproval(plan); say += ' स्क्रीन पर हाँ दबाइए।'; }
      await speakText(say);
    } finally {
      busy = false;
      setStatus(IDLE);
    }
  }

  function askApproval(plan) {
    if (currentPlan && currentPlan !== plan) Arth.cancelPlan(currentPlan);
    currentPlan = plan;
    const list = $('modalList');
    list.textContent = '';
    plan.actions.forEach(function (a) {
      const f = Arth.findAction(a.type);
      const li = document.createElement('li');
      li.textContent = f ? f.def.describe(a.params) : ('अज्ञात काम: ' + a.type);
      list.appendChild(li);
    });
    $('modal').classList.remove('hidden');
    $('yesBtn').onclick = function () {
      $('modal').classList.add('hidden');
      currentPlan = null;
      ensureAudio();
      Arth.execute(plan, uiApi);   // runs inside the tap, so the browser allows opening apps
    };
    $('noBtn').onclick = function () {
      $('modal').classList.add('hidden');
      currentPlan = null;
      Arth.cancelPlan(plan);
    };
  }

  /* ---------- helpers used by agents ---------- */
  function ensureAudio() {
    try {
      if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx.state === 'suspended') audioCtx.resume();
    } catch (e) { /* ignore */ }
  }
  function beep() {
    if (!audioCtx) return;
    [0, 0.35, 0.7].forEach(function (t) {
      const o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.connect(g); g.connect(audioCtx.destination);
      o.frequency.value = 880; g.gain.value = 0.2;
      o.start(audioCtx.currentTime + t); o.stop(audioCtx.currentTime + t + 0.2);
    });
  }
  function timerDone(label) {
    beep();
    if (navigator.vibrate) navigator.vibrate([300, 150, 300, 150, 300]);
    Arth.addChat('sys', '⏰ ' + label + ' पूरा हुआ');
    if ('Notification' in window && Notification.permission === 'granted' && navigator.serviceWorker) {
      navigator.serviceWorker.ready.then(function (reg) { reg.showNotification('ARTH AI', { body: label + ' पूरा हुआ' }); });
    }
    speakText(label + ' पूरा हुआ');
  }
  const uiApi = {
    openFilePicker: function () { $('filePicker').click(); },
    startTimer: function (sec, label) {
      ensureAudio();
      if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission();
      setTimeout(function () { timerDone(label); }, sec * 1000);
    }
  };

  /* ---------- buttons ---------- */
  $('orb').addEventListener('click', async function () {
    if (hf) { toast('हैंड्स-फ़्री चालू है। बोलिए: "Hey Arth ..."'); return; }
    if (busy) return;
    $('orb').classList.add('listening');
    setStatus('सुन रहा हूँ…');
    const heard = await listenOnce();
    $('orb').classList.remove('listening');
    setStatus(IDLE);
    if (!heard) { toast(errText(lastErr)); return; }
    await runCommand(heard);
  });

  $('chatForm').addEventListener('submit', function (e) {
    e.preventDefault();
    const v = $('chatInput').value.trim();
    if (!v) return;
    $('chatInput').value = '';
    runCommand(v);
  });

  $('filePicker').addEventListener('change', function (e) {
    const files = Array.prototype.slice.call(e.target.files || []);
    const box = $('pickedFiles');
    box.textContent = '';
    files.slice(0, 12).forEach(function (f) {
      if (f.type.indexOf('image/') === 0) {
        const img = document.createElement('img');
        img.src = URL.createObjectURL(f);
        box.appendChild(img);
      } else {
        const d = document.createElement('div'); d.textContent = '🎞 ' + f.name; box.appendChild(d);
      }
    });
    if (files.length) { showTab('home'); toast(files.length + ' फ़ाइल चुनी'); }
  });

  $('hfToggle').addEventListener('change', function (e) {
    if (e.target.checked) { hf = true; handsFreeLoop(); toast('हैंड्स-फ़्री चालू। पेज खुला और स्क्रीन ऑन रखिए।'); }
    else { hf = false; }
  });

  async function handsFreeLoop() {
    $('orb').classList.add('listening');
    while (hf) {
      setStatus('"Hey Arth" का इंतज़ार…');
      const heard = await listenOnce();
      if (!hf) break;
      if (lastErr === 'not-allowed' || lastErr === 'service-not-allowed' || lastErr === 'unsupported') {
        toast(errText(lastErr)); break;
      }
      if (!heard) { await sleep(300); continue; }
      const cmd = Arth.extractWake(heard);
      if (cmd === null) continue;
      let command = cmd;
      if (!command) {
        await speakText('जी?');
        command = await listenOnce();
        if (!command) continue;
      }
      await runCommand(command);
    }
    hf = false;
    $('hfToggle').checked = false;
    $('orb').classList.remove('listening');
    setStatus(IDLE);
  }

  /* ---------- settings ---------- */
  function loadSettings() {
    $('apiKey').value = Arth.settings.get('apiKey');
    $('model').value = Arth.settings.get('model');
    $('speak').checked = !!Arth.settings.get('speak');
    document.querySelectorAll('input[name="lang"]').forEach(function (r) { r.checked = r.value === Arth.settings.get('lang'); });
  }
  function saveSettings() {
    Arth.settings.set('apiKey', $('apiKey').value.trim());
    Arth.settings.set('model', $('model').value.trim() || 'claude-haiku-5-5');
    Arth.settings.set('speak', $('speak').checked);
    const sel = document.querySelector('input[name="lang"]:checked');
    Arth.settings.set('lang', sel ? sel.value : 'hi-IN');
  }
  $('saveBtn').addEventListener('click', function () { saveSettings(); toast('सेव हो गया'); });
  $('testBtn').addEventListener('click', async function () {
    saveSettings();
    $('testResult').textContent = 'जाँच रहा हूँ…';
    try {
      const t = await Arth.askClaude('Reply with the single word OK.', [{ role: 'user', content: 'ping' }], 10);
      $('testResult').textContent = '✅ Claude से जुड़ गया: ' + t.slice(0, 40);
    } catch (e) {
      $('testResult').textContent = '❌ ' + e.message;
    }
  });
  $('clearBtn').addEventListener('click', function () {
    Arth.settings.set('apiKey', '');
    $('apiKey').value = '';
    toast('API key हटा दी');
  });

  /* ---------- install + offline ---------- */
  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    deferredInstall = e;
    $('installBtn').hidden = false;
  });
  $('installBtn').addEventListener('click', function () {
    if (deferredInstall) { deferredInstall.prompt(); deferredInstall = null; $('installBtn').hidden = true; }
  });
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(function () { /* works without it */ });
  }

  /* ---------- start ---------- */
  loadSettings();
  renderAgents();
  renderChat();
  renderTasks();
  setStatus(IDLE);
  if (!Arth.settings.get('apiKey')) {
    Arth.addChat('sys', 'सबसे पहले ⚙️ Settings में Claude API key डालिए।');
  }
})();
