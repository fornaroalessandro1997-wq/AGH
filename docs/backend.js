// Collega l'app a Supabase: accesso, dati condivisi in tempo reale, file delle bollette, notifiche.
window.Casa = (() => {
  const cfg = window.CASA_CONFIG || {};
  const pronto = /^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(cfg.url) || /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(cfg.url);
  const sb = pronto && cfg.key ? supabase.createClient(cfg.url, cfg.key) : null;
  const BUCKET = 'bollette';
  let dati = {}, ascolti = {}, caricato = false, canale = null, scritture = 0, inCorso = null;
  let url = {}, urlAl = 0;

  const errore = e => {
    const m = String(e?.message || '');
    if (e?.code === '42501' || /row-level security/i.test(m)) return { code: 'invalid_argument', message: m };
    return { code: 'unavailable', message: m };
  };
  const foto = c => ({
    docs: Object.entries(dati[c] || {}).map(([id, d]) => ({ id, exists: true, data: () => d })),
    metadata: { fromCache: false }
  });
  const avvisa = c => { if (caricato) (ascolti[c] || []).forEach(f => f(foto(c))); };
  const avvisaTutti = () => Object.keys(ascolti).forEach(avvisa);

  async function leggiTutto() {
    const PAG = 1000, tutto = {};
    for (let da = 0; ; da += PAG) {
      const { data, error } = await sb.from('docs').select('coll,id,data').order('coll').order('id').range(da, da + PAG - 1);
      if (error) throw error;
      for (const r of data) (tutto[r.coll] ??= {})[r.id] = r.data;
      if (data.length < PAG) return tutto;
    }
  }
  // Rilegge tutto; se nel frattempo c'e' stata una scrittura, rilegge di nuovo per non perderla.
  function ricarica() {
    return inCorso ??= (async () => {
      try {
        for (let i = 0; i < 4; i++) {
          const prima = scritture, t = await leggiTutto();
          if (prima === scritture) { dati = t; caricato = true; await firme(); avvisaTutti(); return true; }
        }
      } finally { inCorso = null; }
      return false;
    })();
  }
  const ricaricaZitto = () => ricarica().catch(() => false);

  // Indirizzi temporanei (1 ora) per aprire i file privati.
  async function firme() {
    const ids = Object.values(dati.bills || {}).map(b => b.file?.id).filter(Boolean);
    const scaduti = Date.now() - urlAl > 45 * 60e3;
    const servono = ids.filter(i => scaduti || !url[i]);
    if (!servono.length) return false;
    const { data } = await sb.storage.from(BUCKET).createSignedUrls(servono, 3600);
    if (!data) return false;
    if (scaduti) { url = {}; urlAl = Date.now(); }
    data.forEach((d, i) => { if (d.signedUrl) url[servono[i]] = d.signedUrl; });
    return true;
  }
  const firmeDopo = () => firme().then(n => n && avvisa('bills'), () => {});

  const db = {
    collection: c => ({
      onSnapshot(f) { (ascolti[c] ??= []).push(f); if (caricato) f(foto(c)); }
    }),
    doc(p) {
      const [coll, id] = p.split('/');
      const scrivi = async (fai, applica) => {
        scritture++;
        const { error } = await fai();
        scritture++;
        if (error) { ricaricaZitto(); throw errore(error); }
        applica(); avvisa(coll);
        if (coll === 'bills') firmeDopo();
      };
      return {
        set: data => scrivi(() => sb.from('docs').upsert({ coll, id, data }), () => { dati[coll] = { ...dati[coll], [id]: data }; }),
        delete: () => scrivi(() => sb.from('docs').delete().eq('coll', coll).eq('id', id), () => { const x = { ...dati[coll] }; delete x[id]; dati[coll] = x; })
      };
    }
  };

  const assets = {
    async upload(blob, { type }) {
      const id = crypto.randomUUID();
      const { error } = await sb.storage.from(BUCKET).upload(id, blob, { contentType: type });
      if (error) throw { code: /mime|type/i.test(error.message) ? 'unsupported_type' : /quota|limit|large/i.test(error.message) ? 'quota_or_state' : 'upstream_error', message: 'File non accettato.' };
      return { id };
    },
    async delete(id) { const { error } = await sb.storage.from(BUCKET).remove([id]); if (error) throw error; }
  };

  function tempoReale() {
    if (canale) return;
    canale = sb.channel('docs').on('postgres_changes', { event: '*', schema: 'public', table: 'docs' }, p => {
      const r = p.eventType === 'DELETE' ? p.old : p.new;
      if (!caricato || !r?.coll) return;
      scritture++;
      const x = { ...dati[r.coll] };
      if (p.eventType === 'DELETE') delete x[r.id];
      else if (r.data) x[r.id] = r.data;
      else return void ricaricaZitto();
      dati[r.coll] = x; avvisa(r.coll);
      if (r.coll === 'bills') firmeDopo();
    }).subscribe(s => { if (s === 'SUBSCRIBED' && caricato) ricaricaZitto(); });
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && caricato) ricaricaZitto(); });
  addEventListener('online', () => { if (caricato) ricaricaZitto(); });

  // Apre i dati. Lancia {code:'non_membro'} se l'account non e' tra le due persone autorizzate.
  async function apri() {
    const { data, error } = await sb.rpc('e_membro');
    if (error) throw errore(error);
    if (data !== true) throw { code: 'non_membro' };
    await ricarica();
    tempoReale();
  }

  /* notifiche */
  const iphone = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const installata = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const b64 = s => Uint8Array.from(atob((s + '==='.slice((s.length + 3) % 4)).replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
  const statoNotifiche = async () => {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) return 'assenti';
    if (Notification.permission !== 'granted') return 'spente';
    const reg = await navigator.serviceWorker.getRegistration();
    return await reg?.pushManager.getSubscription() ? 'attive' : 'spente';
  };
  async function attivaNotifiche() {
    if (iphone && !installata()) return 'Su iPhone prima installa l’app: in Safari tocca Condividi, poi “Aggiungi alla schermata Home”. Apri l’app da lì e riprova.';
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) return 'Questo browser non supporta le notifiche.';
    if (await Notification.requestPermission() !== 'granted') return 'Le notifiche sono bloccate. Consentile nelle impostazioni del telefono, poi riprova.';
    const { data, error } = await sb.from('push_pubblica').select('chiave').maybeSingle();
    if (error) return 'Non riesco a leggere le impostazioni. Riprova tra poco.';
    if (!data) return 'Le notifiche non sono ancora pronte. Riprova tra poco.';
    const reg = await navigator.serviceWorker.ready, chiave = b64(data.chiave);
    let s = await reg.pushManager.getSubscription();
    if (s && String(new Uint8Array(s.options.applicationServerKey || [])) !== String(chiave)) { await s.unsubscribe(); s = null; }
    s ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: chiave });
    const { error: e2 } = await sb.rpc('registra_push', { p_endpoint: s.endpoint, p_dati: s.toJSON() });
    if (e2) { await s.unsubscribe(); return 'Non salvato: controlla la connessione e riprova.'; }
    await reg.showNotification('Casa nostra', { body: 'Notifiche attive. Ti avviso la sera prima.', icon: 'icons/icon-192.png' });
    return 'Notifiche attive su questo telefono';
  }
  async function provaNotifiche() {
    const { data, error } = await sb.functions.invoke('avviso', { body: {} });
    if (error) return 'Prova non riuscita. Riprova tra poco.';
    return data.mandati ? 'Prova mandata: arriva tra pochi secondi' : 'Nessun telefono raggiunto. Spegni e riattiva le notifiche.';
  }
  async function spegniNotifiche() {
    const reg = await navigator.serviceWorker?.getRegistration(), s = await reg?.pushManager.getSubscription();
    if (s) { await sb.from('push_subs').delete().eq('endpoint', s.endpoint); await s.unsubscribe(); }
    return 'Notifiche spente su questo telefono';
  }

  return {
    sb, db, assets, apri, attivaNotifiche, provaNotifiche, spegniNotifiche, statoNotifiche,
    fileUrl: id => url[id] || '',
    async esci() { try { await spegniNotifiche(); } catch {} await sb.auth.signOut(); location.reload(); }
  };
})();
