/* ARTH AI Web - Phone Agent. To add a new agent: copy the pattern below and call Arth.registerAgent. */
(function (global) {
  'use strict';
  const Arth = global.Arth;

  function pad(n) { return String(n).padStart(2, '0'); }

  /** Chrome "intent://" link: opens an installed app, or the web page if the app is missing. */
  function intentUrl(hostPath, scheme, pkg, fallback) {
    return 'intent://' + hostPath + '#Intent;scheme=' + scheme + ';package=' + pkg +
      ';S.browser_fallback_url=' + encodeURIComponent(fallback) + ';end';
  }

  function calendarUrl(title, dt) {
    const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(String(dt));
    if (!m) throw new Error('समय का फ़ॉर्मैट सही नहीं (' + dt + ')');
    const start = m[1] + m[2] + m[3] + 'T' + m[4] + m[5] + '00';
    const d = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
    d.setMinutes(d.getMinutes() + 30);
    const end = d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) +
      'T' + pad(d.getHours()) + pad(d.getMinutes()) + '00';
    return 'https://calendar.google.com/calendar/render?action=TEMPLATE&text=' +
      encodeURIComponent(title) + '&dates=' + start + '/' + end;
  }

  function need(p, k) {
    const v = p[k];
    if (v === undefined || String(v).trim() === '') throw new Error("'" + k + "' नहीं मिला");
    return String(v).trim();
  }

  function resolveApp(name) {
    const n = String(name || '').toLowerCase();
    if (n.indexOf('insta') >= 0 || n.indexOf('इंस्टा') >= 0) return 'instagram';
    if (n.indexOf('whats') >= 0 || n.indexOf('व्हाट्स') >= 0 || n.indexOf('वॉट्स') >= 0) return 'whatsapp';
    if (n.indexOf('youtube') >= 0 || n.indexOf('यूट्यूब') >= 0 || n === 'yt') return 'youtube';
    if (n.indexOf('chrome') >= 0 || n.indexOf('browser') >= 0 || n.indexOf('google') >= 0 || n.indexOf('क्रोम') >= 0) return 'chrome';
    return null;
  }

  const APP_NAV = {
    instagram: { text: 'Instagram खोल रहा हूँ', nav: { kind: 'self', url: intentUrl('www.instagram.com/', 'https', 'com.instagram.android', 'https://www.instagram.com/') } },
    whatsapp: { text: 'WhatsApp खोल रहा हूँ', nav: { kind: 'self', url: intentUrl('send/', 'whatsapp', 'com.whatsapp', 'https://wa.me/') } },
    youtube: { text: 'YouTube खोल रहा हूँ', nav: { kind: 'self', url: intentUrl('www.youtube.com/', 'https', 'com.google.android.youtube', 'https://www.youtube.com/') } },
    chrome: { text: 'Google खोल रहा हूँ', nav: { kind: 'blank', url: 'https://www.google.com/' } }
  };

  const phone = {
    name: 'Phone Agent (Web)',
    status: 'BUILT · TESTING PENDING',
    spec: [
      '- {"type":"open_app","app":"instagram | whatsapp | youtube | chrome"}  (only these four work in the web version)',
      '- {"type":"youtube_search","query":"<text>"}',
      '- {"type":"web_search","query":"<text>"}  (Google search)',
      '- {"type":"open_url","url":"https://..."}',
      '- {"type":"open_gallery"}  (opens the phone\'s photo/video picker, not the Gallery app)',
      '- {"type":"dial","number":"<digits with country code>"}  (opens the dialer, the user presses call)',
      '- {"type":"whatsapp_message","phone":"<digits with country code>","text":"<message>"}  (prepares the message in WhatsApp)',
      '- {"type":"share_text","text":"<text>"}',
      '- {"type":"set_timer","seconds":<number>,"label":"<text>"}  (works only while this page stays open)',
      '- {"type":"add_reminder","title":"<text>","datetime":"YYYY-MM-DDTHH:MM"}  (opens Google Calendar with the event ready; the user presses Save)'
    ].join('\n'),
    notes: '- This is the WEB version: it cannot set clock alarms. For an alarm request use add_reminder and say in "reply" that it will be a calendar reminder.',
    actions: {
      open_app: {
        describe: function (p) { return (p.app || 'ऐप') + ' खोलना'; },
        run: function (p) {
          const key = resolveApp(need(p, 'app'));
          if (!key) throw new Error("'" + p.app + "' वेब वर्शन से नहीं खुल सकता (PLATFORM LIMITATION). सिर्फ़ Instagram, WhatsApp, YouTube, Chrome।");
          return APP_NAV[key];
        }
      },
      youtube_search: {
        describe: function (p) { return "YouTube पर '" + p.query + "' खोजना"; },
        run: function (p) {
          const q = encodeURIComponent(need(p, 'query'));
          return { text: 'YouTube पर खोज रहा हूँ', nav: { kind: 'self', url: intentUrl('www.youtube.com/results?search_query=' + q, 'https', 'com.google.android.youtube', 'https://www.youtube.com/results?search_query=' + q) } };
        }
      },
      web_search: {
        describe: function (p) { return "Google पर '" + p.query + "' खोजना"; },
        run: function (p) {
          return { text: "'" + need(p, 'query') + "' सर्च कर रहा हूँ", nav: { kind: 'blank', url: 'https://www.google.com/search?q=' + encodeURIComponent(p.query) } };
        }
      },
      open_url: {
        describe: function (p) { return 'लिंक खोलना: ' + p.url; },
        run: function (p) {
          const url = need(p, 'url');
          if (!/^https?:\/\//i.test(url)) throw new Error('सिर्फ़ http/https लिंक खुल सकते हैं');
          return { text: 'लिंक खोल रहा हूँ', nav: { kind: 'blank', url: url } };
        }
      },
      open_gallery: {
        describe: function () { return 'फ़ोटो/वीडियो चुनने की स्क्रीन खोलना'; },
        run: function (p, ui) {
          if (!ui.openFilePicker) throw new Error('फ़ाइल चुनने की सुविधा उपलब्ध नहीं');
          ui.openFilePicker();
          return { text: 'फ़ाइल चुनने की स्क्रीन खुली (Gallery ऐप सीधे नहीं खुल सकता: PLATFORM LIMITATION)' };
        }
      },
      dial: {
        describe: function (p) { return p.number + ' के लिए डायलर खोलना'; },
        sensitive: true,
        run: function (p) {
          const number = need(p, 'number').replace(/[^\d+]/g, '');
          if (number.length < 3) throw new Error('नंबर सही नहीं है');
          return { text: 'डायलर खुल रहा है, कॉल का बटन आप दबाइए', nav: { kind: 'self', url: 'tel:' + number } };
        }
      },
      whatsapp_message: {
        describe: function (p) { return 'WhatsApp पर ' + p.phone + ' को संदेश तैयार करना: "' + p.text + '"'; },
        sensitive: true,
        run: function (p) {
          const ph = need(p, 'phone').replace(/\D/g, '');
          if (ph.length < 8) throw new Error('फ़ोन नंबर (कंट्री कोड के साथ) सही नहीं है');
          const t = encodeURIComponent(need(p, 'text'));
          return { text: 'WhatsApp में संदेश तैयार है, भेजने के लिए Send आप दबाइए', nav: { kind: 'self', url: intentUrl('send?phone=' + ph + '&text=' + t, 'whatsapp', 'com.whatsapp', 'https://wa.me/' + ph + '?text=' + t) } };
        }
      },
      share_text: {
        describe: function (p) { return 'टेक्स्ट शेयर करना: "' + p.text + '"'; },
        sensitive: true,
        run: function (p) {
          const text = need(p, 'text');
          if (!global.navigator || !global.navigator.share) throw new Error('इस ब्राउज़र में शेयर की सुविधा नहीं');
          global.navigator.share({ text: text }).catch(function () {});
          return { text: 'शेयर विकल्प खुल गए' };
        }
      },
      set_timer: {
        describe: function (p) { return p.seconds + ' सेकंड का टाइमर (पेज खुला रखना होगा)'; },
        run: function (p, ui) {
          const sec = parseInt(need(p, 'seconds'), 10);
          if (!(sec >= 1 && sec <= 86400)) throw new Error('टाइमर 1 सेकंड से 24 घंटे के बीच हो');
          if (!ui.startTimer) throw new Error('टाइमर उपलब्ध नहीं');
          ui.startTimer(sec, (p.label || 'टाइमर'));
          return { text: sec + ' सेकंड का टाइमर शुरू (पेज खुला रखिए)' };
        }
      },
      add_reminder: {
        describe: function (p) { return 'रिमाइंडर: ' + p.title + ' (' + p.datetime + ')'; },
        run: function (p) {
          const title = need(p, 'title');
          return { text: 'Google Calendar में रिमाइंडर तैयार है, Save आप दबाइए', nav: { kind: 'blank', url: calendarUrl(title, need(p, 'datetime')) } };
        }
      }
    }
  };

  Arth.registerAgent(phone);
  Arth._test = { intentUrl: intentUrl, calendarUrl: calendarUrl, resolveApp: resolveApp };
})(typeof window !== 'undefined' ? window : globalThis);
