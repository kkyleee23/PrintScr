const NAMES = {
  key: 'sf_gemini_key',
  theme: 'ps_theme',
  progress: 'ps_progress',
  owned: 'ps_owned',
  last: 'ps_last',
};

export const storage = {
  get(name) {
    try { return localStorage.getItem(NAMES[name]); } catch { return null; }
  },
  set(name, value) {
    try { localStorage.setItem(NAMES[name], value); } catch {}
  },
  remove(name) {
    try { localStorage.removeItem(NAMES[name]); } catch {}
  },
  json(name, empty) {
    try { return JSON.parse(this.get(name)) || empty; } catch { return empty; }
  },
};
