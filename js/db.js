/**
 * TeamAnalysis
 * © Copyright 2026 Loris Salerno (TAASALO3) - loris.salerno@swisscom.com
 * Tutti i diritti riservati.
 */
const DB_NAME = 'TeamAnalysisDB';
const DB_VERSION = 5;

const db = {
    _db: null,

    init: function() {
        return new Promise((resolve, reject) => {
            const request = indexedDB.open(DB_NAME, DB_VERSION);

            request.onupgradeneeded = function(event) {
                const database = event.target.result;
                const oldVersion = event.oldVersion;
                // Settings store
                if (!database.objectStoreNames.contains('settings')) {
                    database.createObjectStore('settings', { keyPath: 'key' });
                }
                // Performance store: id, year, date, employee, data{}
                if (!database.objectStoreNames.contains('performance')) {
                    const perfStore = database.createObjectStore('performance', { keyPath: 'id', autoIncrement: true });
                    perfStore.createIndex('year', 'year', { unique: false });
                    perfStore.createIndex('date', 'date', { unique: false });
                }
                // Sales store: id, year, date, employee, data{}
                if (!database.objectStoreNames.contains('sales')) {
                    const salesStore = database.createObjectStore('sales', { keyPath: 'id', autoIncrement: true });
                    salesStore.createIndex('year', 'year', { unique: false });
                    salesStore.createIndex('date', 'date', { unique: false });
                }
                // Stati store: id, year, date, employee, data{} (tempi di lavoro/pause/meeting ecc.)
                if (!database.objectStoreNames.contains('stati')) {
                    const statiStore = database.createObjectStore('stati', { keyPath: 'id', autoIncrement: true });
                    statiStore.createIndex('year', 'year', { unique: false });
                    statiStore.createIndex('date', 'date', { unique: false });
                }
                // Anonymous mapping: id, year, realName, anonId
                if (!database.objectStoreNames.contains('anonymous_map')) {
                    const anonStore = database.createObjectStore('anonymous_map', { keyPath: 'id', autoIncrement: true });
                    anonStore.createIndex('year', 'year', { unique: false });
                }
                // Widgets
                if (!database.objectStoreNames.contains('dashboard_widgets')) {
                    database.createObjectStore('dashboard_widgets', { keyPath: 'id' }); // id can be string generated
                }
                // Custom Stats
                if (!database.objectStoreNames.contains('custom_stats')) {
                    database.createObjectStore('custom_stats', { keyPath: 'id' });
                }
                // Goals
                if (!database.objectStoreNames.contains('goals')) {
                    const goalsStore = database.createObjectStore('goals', { keyPath: 'id' });
                    goalsStore.createIndex('year', 'year', { unique: false });
                }
                // Import Logs Store
                if (!database.objectStoreNames.contains('import_logs')) {
                    const logStore = database.createObjectStore('import_logs', { keyPath: 'id', autoIncrement: true });
                    logStore.createIndex('timestamp', 'timestamp', { unique: false });
                }

                // Migration v1 -> v2: add year index to goals if store already exists
                if (oldVersion < 2 && database.objectStoreNames.contains('goals')) {
                    const goalsStore = event.currentTarget.transaction.objectStore('goals');
                    if (!goalsStore.indexNames.contains('year')) {
                        goalsStore.createIndex('year', 'year', { unique: false });
                    }
                }

                // Migration v3 -> v4: add dedupKey index to performance and sales
                if (oldVersion < 4) {
                    ['performance', 'sales'].forEach(storeName => {
                        if (database.objectStoreNames.contains(storeName)) {
                            const store = event.currentTarget.transaction.objectStore(storeName);
                            if (!store.indexNames.contains('dedupKey')) {
                                store.createIndex('dedupKey', 'dedupKey', { unique: false });
                            }
                            // Backfill dedupKey on existing records
                            const cursorReq = store.openCursor();
                            cursorReq.onsuccess = (event) => {
                                const cursor = event.target.result;
                                if (cursor) {
                                    const item = cursor.value;
                                    if (!item.dedupKey) {
                                        item.dedupKey = db.buildDedupKey(item);
                                        cursor.update(item);
                                    }
                                    cursor.continue();
                                }
                            };
                        }
                    });
                }

                // Migration v4 -> v5: add dedupKey index to stati
                if (oldVersion < 5 && database.objectStoreNames.contains('stati')) {
                    const statiStore = event.currentTarget.transaction.objectStore('stati');
                    if (!statiStore.indexNames.contains('dedupKey')) {
                        statiStore.createIndex('dedupKey', 'dedupKey', { unique: false });
                    }
                    const statiCursorReq = statiStore.openCursor();
                    statiCursorReq.onsuccess = (event) => {
                        const cursor = event.target.result;
                        if (cursor) {
                            const item = cursor.value;
                            if (!item.dedupKey) {
                                item.dedupKey = db.buildDedupKey(item);
                                cursor.update(item);
                            }
                            cursor.continue();
                        }
                    };
                }
            };

            request.onsuccess = (event) => {
                this._db = event.target.result;
                resolve();
            };

            request.onerror = (event) => {
                reject('Error opening DB: ' + event.target.error);
            };
        });
    },

    _ensureDb: async function() {
        if (!this._db) {
            await this.init();
        }
    },

    getSetting: async function(key, defaultValue = null) {
        await this._ensureDb();
        return new Promise((resolve, reject) => {
            const transaction = this._db.transaction(['settings'], 'readonly');
            const store = transaction.objectStore('settings');
            const request = store.get(key);
            request.onsuccess = () => {
                resolve(request.result ? request.result.value : defaultValue);
            };
            request.onerror = () => reject(request.error);
        });
    },

    setSetting: async function(key, value) {
        await this._ensureDb();
        return new Promise((resolve, reject) => {
            const transaction = this._db.transaction(['settings'], 'readwrite');
            const store = transaction.objectStore('settings');
            const request = store.put({ key: key, value: value });
            request.onsuccess = () => resolve();
            request.onerror = () => reject(request.error);
        });
    },

    // Generic get all
    getAll: async function(storeName, indexName = null, indexValue = null) {
        await this._ensureDb();
        return new Promise((resolve, reject) => {
            const transaction = this._db.transaction([storeName], 'readonly');
            const store = transaction.objectStore(storeName);
            let request;
            
            if (indexName && indexValue !== null) {
                const index = store.index(indexName);
                request = index.getAll(IDBKeyRange.only(indexValue));
            } else {
                request = store.getAll();
            }

            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
    },

    // Build a deduplication key for a performance/sales record
    buildDedupKey: function(item) {
        const employee = (item.employee || '').trim();
        const date = item.date || '';
        const skill = (item.skill || '');
        if (item.category === 'sales' || item.data && item.data.Product) {
            const product = (item.data && item.data.Product) || skill;
            return `sales|${employee}|${date}|${product}`;
        }
        return `perf|${employee}|${date}|${skill}`;
    },

    // Generic add multiple items (deduplicates on dedupKey for performance/sales)
    addMultiple: async function(storeName, items) {
        await this._ensureDb();
        const readStore = this._db.transaction([storeName], 'readonly').objectStore(storeName);

        if (!readStore.indexNames.contains('dedupKey')) {
            return new Promise((resolve, reject) => {
                const transaction = this._db.transaction([storeName], 'readwrite');
                const store = transaction.objectStore(storeName);
                items.forEach(item => store.put(item));

                transaction.oncomplete = () => resolve();
                transaction.onerror = () => reject(transaction.error);
            });
        }

        const existingKeys = new Set();
        const index = readStore.index('dedupKey');
        const keyRequest = index.openCursor();
        await new Promise((resolve, reject) => {
            keyRequest.onsuccess = (event) => {
                const cursor = event.target.result;
                if (cursor) {
                    existingKeys.add(cursor.key);
                    cursor.continue();
                } else {
                    resolve();
                }
            };
            keyRequest.onerror = () => reject(keyRequest.error);
        });

        const toAdd = [];
        const batchKeys = new Set();
        let skipped = 0;
        items.forEach(item => {
            const key = this.buildDedupKey(item);
            if (existingKeys.has(key) || batchKeys.has(key)) {
                skipped++;
                return;
            }
            item.dedupKey = key;
            batchKeys.add(key);
            toAdd.push(item);
        });

        if (toAdd.length === 0) {
            return skipped;
        }

        return new Promise((resolve, reject) => {
            const transaction = this._db.transaction([storeName], 'readwrite');
            const writeStore = transaction.objectStore(storeName);
            toAdd.forEach(item => writeStore.put(item));

            transaction.oncomplete = () => resolve(skipped);
            transaction.onerror = () => reject(transaction.error);
        });
    },

    // Delete records from a date onwards (for CSV import replace logic)
    deleteFromDate: async function(storeName, dateString, skillName = null) {
        await this._ensureDb();
        return new Promise((resolve, reject) => {
            const transaction = this._db.transaction([storeName], 'readwrite');
            const store = transaction.objectStore(storeName);
            const index = store.index('date');
            
            // Delete anything >= dateString
            const range = IDBKeyRange.lowerBound(dateString);
            const request = index.openCursor(range);
            
            request.onsuccess = (event) => {
                const cursor = event.target.result;
                if (cursor) {
                    const item = cursor.value;
                    if (!skillName || item.skill === skillName) {
                        if (item.isManual) {
                            if (item.data && item.manualMetrics) {
                                let hasNonManual = false;
                                Object.keys(item.data).forEach(k => {
                                    if (storeName === 'sales' && k === 'Product') return;
                                    if (!item.manualMetrics[k]) {
                                        delete item.data[k];
                                        hasNonManual = true;
                                    }
                                });
                                const keys = Object.keys(item.data);
                                if (keys.length === 0 || (storeName === 'sales' && keys.length === 1 && keys[0] === 'Product')) {
                                    cursor.delete();
                                } else if (hasNonManual) {
                                    cursor.update(item);
                                }
                            }
                        } else {
                            cursor.delete();
                        }
                    }
                    cursor.continue();
                } else {
                    resolve();
                }
            };
            request.onerror = () => reject(request.error);
        });
    },

    deleteRecord: function(storeName, id) {
        return new Promise((resolve, reject) => {
            const transaction = this._db.transaction([storeName], 'readwrite');
            const store = transaction.objectStore(storeName);
            const request = store.delete(id);
            request.onsuccess = () => resolve();
            request.onerror = () => reject(request.error);
        });
    },

    putRecord: function(storeName, item) {
        return new Promise((resolve, reject) => {
            const transaction = this._db.transaction([storeName], 'readwrite');
            const store = transaction.objectStore(storeName);
            const request = store.put(item);
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
    },

    updateRecord: function(storeName, item) {
        return this.putRecord(storeName, item);
    },

    deleteBySkill: function(storeName, skillName, year = null) {
        return new Promise((resolve, reject) => {
            const transaction = this._db.transaction([storeName], 'readwrite');
            const store = transaction.objectStore(storeName);
            const request = store.openCursor();
            
            request.onsuccess = (event) => {
                const cursor = event.target.result;
                if (cursor) {
                    const val = cursor.value;
                    if (val.skill === skillName && (!year || val.year === year)) {
                        if (val.isManual) {
                            if (val.data && val.manualMetrics) {
                                let hasNonManual = false;
                                Object.keys(val.data).forEach(k => {
                                    if (storeName === 'sales' && k === 'Product') return;
                                    if (!val.manualMetrics[k]) {
                                        delete val.data[k];
                                        hasNonManual = true;
                                    }
                                });
                                const keys = Object.keys(val.data);
                                if (keys.length === 0 || (storeName === 'sales' && keys.length === 1 && keys[0] === 'Product')) {
                                    cursor.delete();
                                } else if (hasNonManual) {
                                    cursor.update(val);
                                }
                            }
                        } else {
                            cursor.delete();
                        }
                    }
                    cursor.continue();
                } else {
                    resolve();
                }
            };
            request.onerror = () => reject(request.error);
        });
    },

    renameSkill: async function(oldName, newName) {
        const perf = await this.getAll('performance');
        const perfToUpdate = perf.filter(p => p.skill === oldName);
        if (perfToUpdate.length > 0) {
            const transaction = this._db.transaction(['performance'], 'readwrite');
            const store = transaction.objectStore('performance');
            perfToUpdate.forEach(p => {
                p.skill = newName;
                store.put(p);
            });
        }
        const stats = await this.getAll('custom_stats');
        const statsToUpdate = stats.filter(s => s.skill === oldName);
        if (statsToUpdate.length > 0) {
            const transaction = this._db.transaction(['custom_stats'], 'readwrite');
            const store = transaction.objectStore('custom_stats');
            statsToUpdate.forEach(s => {
                s.skill = newName;
                store.put(s);
            });
        }
        const goals = await this.getAll('goals');
        const goalsToUpdate = goals.filter(g => g.skill === oldName);
        if (goalsToUpdate.length > 0) {
            const transaction = this._db.transaction(['goals'], 'readwrite');
            const store = transaction.objectStore('goals');
            goalsToUpdate.forEach(g => {
                g.skill = newName;
                store.put(g);
            });
        }
    },

    deleteSkill: async function(skillName) {
        const stores = ['performance', 'custom_stats', 'goals', 'sales'];
        for (const storeName of stores) {
            const all = await this.getAll(storeName);
            const toDelete = all.filter(r => r.skill === skillName);
            if (toDelete.length === 0) continue;
            await new Promise((resolve, reject) => {
                const transaction = this._db.transaction([storeName], 'readwrite');
                const store = transaction.objectStore(storeName);
                toDelete.forEach(r => store.delete(r.id));
                transaction.oncomplete = () => resolve();
                transaction.onerror = () => reject(transaction.error);
            });
        }
        const maps = await this.getAll('anonymous_map');
        const mapsToUpdate = maps.filter(m => Array.isArray(m.skills) && m.skills.includes(skillName));
        if (mapsToUpdate.length > 0) {
            await new Promise((resolve, reject) => {
                const transaction = this._db.transaction(['anonymous_map'], 'readwrite');
                const store = transaction.objectStore('anonymous_map');
                mapsToUpdate.forEach(m => {
                    m.skills = m.skills.filter(s => s !== skillName);
                    store.put(m);
                });
                transaction.oncomplete = () => resolve();
                transaction.onerror = () => reject(transaction.error);
            });
        }
    },
    
    // Gruppi di store per i tre tipi di backup
    backupGroups: {
        full: ['settings', 'performance', 'sales', 'stati', 'anonymous_map', 'dashboard_widgets', 'custom_stats', 'goals'],
        structure: ['settings', 'dashboard_widgets', 'custom_stats', 'goals'],
        database: ['performance', 'sales', 'stati', 'anonymous_map']
    },

    // Backup to JSON: group = 'full' (tutto) | 'structure' (template/grafici, senza dati e collaboratori) | 'database' (solo dati e collaboratori)
    // Se anonymous è true, esporta i nomi già sostituiti con Collab. X (ID da Collaboratori) e marca __meta.anonymous
    exportJSON: async function(group = 'full', anonymous = false) {
        const stores = this.backupGroups[group] || this.backupGroups.full;
        const backup = {};
        backup.__meta = { type: group, exportedAt: new Date().toISOString(), anonymous: !!anonymous };

        for (const storeName of stores) {
            backup[storeName] = await this.getAll(storeName);
        }

        if (anonymous) {
            const anonMapRaw = backup['anonymous_map'] || [];
            const realToAnon = {};
            anonMapRaw.forEach(m => { if (m.realName) realToAnon[m.realName] = m.anonId; });
            const toAnonName = (anonId) => `Collab. ${anonId}`;

            ['performance', 'sales', 'stati'].forEach(s => {
                if (Array.isArray(backup[s])) {
                    backup[s] = backup[s].map(rec => {
                        const copy = { ...rec, data: rec.data ? { ...rec.data } : rec.data };
                        const anonId = realToAnon[copy.employee];
                        if (copy.employee && anonId !== undefined && anonId !== null && anonId !== '') {
                            const anonName = toAnonName(anonId);
                            copy.employee = anonName;
                            const skill = copy.skill || '';
                            const product = (copy.data && copy.data.Product) ? copy.data.Product : skill;
                            const isSales = copy.category === 'sales' || (copy.data && copy.data.Product);
                            copy.dedupKey = isSales ? `sales|${anonName}|${copy.date}|${product}` : `perf|${anonName}|${copy.date}|${skill}`;
                        }
                        return copy;
                    });
                }
            });

            if (Array.isArray(backup['goals'])) {
                backup['goals'] = backup['goals'].map(g => {
                    const copy = { ...g };
                    const emp = copy.employee;
                    const anonId = emp ? realToAnon[emp] : undefined;
                    if (emp && anonId !== undefined && anonId !== null && anonId !== '') {
                        const anonName = toAnonName(anonId);
                        copy.employee = anonName;
                        if (typeof copy.id === 'string' && emp) {
                            copy.id = copy.id.split(emp).join(anonName);
                        }
                    }
                    return copy;
                });
            }

            if (Array.isArray(backup['anonymous_map'])) {
                backup['anonymous_map'] = backup['anonymous_map'].map(m => ({
                    ...m,
                    realName: toAnonName(m.anonId)
                }));
            }

            if (Array.isArray(backup['settings'])) {
                let hasAnon = false;
                let hasLocked = false;
                backup['settings'] = backup['settings'].map(s => {
                    if (s.key === 'isAnonymous') { hasAnon = true; return { key: 'isAnonymous', value: true }; }
                    if (s.key === 'isAnonymousLocked') { hasLocked = true; return { key: 'isAnonymousLocked', value: true }; }
                    // anonimizza chiavi per-employee (es. ind_goals_config_Nome Cognome)
                    if (typeof s.key === 'string') {
                        let newKey = s.key;
                        Object.keys(realToAnon).forEach(real => {
                            if (newKey.includes(real)) newKey = newKey.split(real).join(toAnonName(realToAnon[real]));
                        });
                        if (newKey !== s.key) return { key: newKey, value: s.value };
                    }
                    return s;
                });
                if (!hasAnon) backup['settings'].push({ key: 'isAnonymous', value: true });
                if (!hasLocked) backup['settings'].push({ key: 'isAnonymousLocked', value: true });
            }

            // custom_stats e dashboard_widgets normalmente non contengono nomi reali; nessun trattamento
        }

        return JSON.stringify(backup);
    },
    
    // Import from JSON — sostituzione totale: quando il backup è "full" cancella
    // completamente il contenuto locale prima di importare, evitando raddoppi
    importJSON: async function(jsonString) {
        await this._ensureDb();
        const backup = JSON.parse(jsonString);
        const metaType = (backup.__meta && backup.__meta.type) || 'full';
        const storesInFile = Object.keys(backup).filter(s => s !== '__meta' && this._db.objectStoreNames.contains(s));

        // Determina quali store vanno svuotati prima dell'import
        let storesToClear;
        if (metaType === 'full') {
            // Full: svuota tutto (dati + struttura + settings) per sostituzione 1:1
            const allKnown = [...this.backupGroups.full, 'import_logs'];
            storesToClear = allKnown.filter(s => this._db.objectStoreNames.contains(s));
        } else if (metaType === 'database') {
            storesToClear = this.backupGroups.database.filter(s => this._db.objectStoreNames.contains(s));
        } else if (metaType === 'structure') {
            storesToClear = this.backupGroups.structure.filter(s => this._db.objectStoreNames.contains(s));
        } else {
            // Legacy o tipo sconosciuto: svuota solo gli store contenuti nel file
            storesToClear = storesInFile;
        }
        // Assicura che tutti gli store del file siano comunque svuotati
        storesInFile.forEach(s => { if (!storesToClear.includes(s)) storesToClear.push(s); });

        // Fase 1: clear sequenziale per store (transaction dedicata per evitare interleaving clear/put)
        for (const storeName of storesToClear) {
            if (!this._db.objectStoreNames.contains(storeName)) continue;
            await new Promise((resolve, reject) => {
                const tx = this._db.transaction([storeName], 'readwrite');
                const store = tx.objectStore(storeName);
                const req = store.clear();
                req.onerror = () => reject(req.error);
                tx.oncomplete = () => resolve();
                tx.onerror = () => reject(tx.error);
                tx.onabort = () => reject(tx.error || new Error('Transaction aborted clear ' + storeName));
            });
        }

        // Fase 2: inserimento dati dal file (uno store per volta)
        for (const storeName of storesInFile) {
            const items = backup[storeName];
            if (!Array.isArray(items) || items.length === 0) continue;
            await new Promise((resolve, reject) => {
                const tx = this._db.transaction([storeName], 'readwrite');
                const store = tx.objectStore(storeName);
                tx.oncomplete = () => resolve();
                tx.onerror = () => reject(tx.error);
                tx.onabort = () => reject(tx.error || new Error('Transaction aborted put ' + storeName));
                items.forEach(item => {
                    try { store.put(item); } catch (e) {}
                });
            });
        }
    },

    addImportLog: function(text, isError = false, type = 'Import') {
        return new Promise((resolve, reject) => {
            if (!this._db || !this._db.objectStoreNames.contains('import_logs')) {
                resolve();
                return;
            }
            const tx = this._db.transaction(['import_logs'], 'readwrite');
            const store = tx.objectStore('import_logs');
            const logEntry = {
                timestamp: Date.now(),
                dateStr: new Date().toLocaleString(),
                text: text,
                isError: !!isError,
                type: type
            };
            store.add(logEntry);
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
        });
    },

    getImportLogs: function() {
        return this.getAll('import_logs');
    },

    cleanOldImportLogs: async function(days = 30) {
        if (!this._db || !this._db.objectStoreNames.contains('import_logs')) return 0;
        const cutoff = Date.now() - (days * 24 * 60 * 60 * 1000);
        const logs = await this.getAll('import_logs');
        const oldLogs = logs.filter(l => (l.timestamp || 0) < cutoff);

        if (oldLogs.length > 0) {
            const tx = this._db.transaction(['import_logs'], 'readwrite');
            const store = tx.objectStore('import_logs');
            oldLogs.forEach(l => store.delete(l.id));
            await new Promise(resolve => { tx.oncomplete = resolve; });
        }
        return oldLogs.length;
    }
};

window.appDb = db;
