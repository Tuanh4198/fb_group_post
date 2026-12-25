/* Lưu ảnh trong IndexedDB (tránh giới hạn dung lượng chrome.storage).
 * Bản ghi: { id, name, type, dataUrl, size, createdAt } */
(function (root) {
  'use strict';
  const DB_NAME = 'fbgp';
  const DB_VERSION = 1;
  const STORE = 'images';
  let dbPromise = null;

  function open() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise(function (resolve, reject) {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = function () {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' });
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { dbPromise = null; reject(req.error); };
    });
    return dbPromise;
  }

  function tx(mode, fn) {
    return open().then(function (db) {
      return new Promise(function (resolve, reject) {
        const t = db.transaction(STORE, mode);
        const store = t.objectStore(STORE);
        let result;
        Promise.resolve(fn(store, function (r) { result = r; })).catch(reject);
        t.oncomplete = function () { resolve(result); };
        t.onerror = function () { reject(t.error); };
        t.onabort = function () { reject(t.error || new Error('Giao dịch IndexedDB bị huỷ')); };
      });
    });
  }

  function reqP(req) {
    return new Promise(function (resolve, reject) {
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
  }

  const FBGPDB = {
    putImage: function (img) {
      return tx('readwrite', function (s) { s.put(img); }).then(function () { return img.id; });
    },
    putImages: function (imgs) {
      return tx('readwrite', function (s) { imgs.forEach(function (i) { s.put(i); }); });
    },
    getImage: function (id) {
      return tx('readonly', function (s, set) { return reqP(s.get(id)).then(set); });
    },
    getImages: function (ids) {
      return Promise.all((ids || []).map(FBGPDB.getImage)).then(function (a) { return a.filter(Boolean); });
    },
    getAllImages: function () {
      return tx('readonly', function (s, set) { return reqP(s.getAll()).then(set); });
    },
    /** Chỉ id ảnh (không đọc dữ liệu ảnh) – dùng cho dọn ảnh mồ côi. */
    getAllIds: function () {
      return tx('readonly', function (s, set) { return reqP(s.getAllKeys()).then(set); });
    },
    deleteImage: function (id) {
      return tx('readwrite', function (s) { s.delete(id); });
    },
    deleteImages: function (ids) {
      return tx('readwrite', function (s) { (ids || []).forEach(function (id) { s.delete(id); }); });
    },
    clearImages: function () {
      return tx('readwrite', function (s) { s.clear(); });
    }
  };

  root.FBGPDB = FBGPDB;
})(typeof self !== 'undefined' ? self : globalThis);
