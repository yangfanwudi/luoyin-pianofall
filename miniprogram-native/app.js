// 落音小程序 · 全局设置与收藏
const SETTINGS_KEY = 'luoyin.settings.v1';
const FAV_KEY = 'luoyin.favorites.v1';

const DEFAULTS = {
  noteSystem: 'scientific',
  volume: 70,
  a4: 440,
  hints: true,
  difficulty: 'novice'
};

App({
  globalData: {
    settings: Object.assign({}, DEFAULTS),
    favorites: [],
    pendingSongId: ''
  },

  onLaunch() {
    if (typeof wx.onError === 'function') {
      wx.onError((msg) => { console.error('[luoyin]', msg); });
    }
    if (typeof wx.onUnhandledRejection === 'function') {
      wx.onUnhandledRejection((res) => { console.error('[luoyin] unhandled', res && res.reason); });
    }
    try {
      const saved = wx.getStorageSync(SETTINGS_KEY);
      if (saved && typeof saved === 'object') {
        Object.keys(DEFAULTS).forEach((k) => {
          if (typeof saved[k] !== 'undefined') this.globalData.settings[k] = saved[k];
        });
      }
      const fav = wx.getStorageSync(FAV_KEY);
      if (Array.isArray(fav)) this.globalData.favorites = fav;
    } catch (e) {}
  },

  saveSettings(patch) {
    Object.assign(this.globalData.settings, patch || {});
    try {
      wx.setStorageSync(SETTINGS_KEY, this.globalData.settings);
    } catch (e) {}
  },

  toggleFavorite(id) {
    const fav = this.globalData.favorites.slice();
    const i = fav.indexOf(id);
    if (i >= 0) fav.splice(i, 1);
    else fav.push(id);
    this.globalData.favorites = fav;
    try {
      wx.setStorageSync(FAV_KEY, fav);
    } catch (e) {}
    return i < 0;
  },

  isFavorite(id) {
    return this.globalData.favorites.indexOf(id) >= 0;
  }
});
