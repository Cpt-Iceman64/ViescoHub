const assert = require('node:assert/strict');
require('../js/absences-team-sync.js');
const { start, valid } = globalThis.AbsencesTeamSync;
const copy = x => JSON.parse(JSON.stringify(x));
const wait = () => new Promise(resolve => setImmediate(resolve));
const initial = { '6 1': { staff: 'Guillaume' }, '6 2': { staff: 'Myriam' } };
assert.equal(valid(initial), true);
assert.equal(valid({}), false);
assert.equal(valid({ '6 1': { staff: '' } }), false);
assert.equal(valid({ '6 1': 'Guillaume' }), false);
assert.equal(valid(null), false);

function server() {
    let data = null, offline = false;
    const listeners = [];
    const snapshot = () => ({ exists: !!data, data: () => copy(data), metadata: {} });
    const ref = { onSnapshot(options, fn) { listeners.push(fn); fn(snapshot()); } };
    const db = {
        collection: () => ({ doc: () => ref }),
        async runTransaction(fn) {
            if (offline) throw new Error('Hors connexion');
            let next;
            await fn({ get: async () => snapshot(), set: (_, value) => { next = value; } });
            if (next) { data = copy(next); listeners.forEach(fn => fn(snapshot())); }
        }
    };
    return { db, setOffline: value => { offline = value; }, read: () => copy(data) };
}
function client(server, mapping = initial) {
    let local = copy(mapping), editing = false;
    const cache = new Map();
    const api = start({ db: server.db,
        storage: { getItem: k => cache.get(k) || null, setItem: (k, v) => cache.set(k, v), removeItem: k => cache.delete(k) },
        getMapping: () => local, applyMapping: v => { local = v; },
        isEditing: () => editing, status: () => {}
    });
    return { api, cache, get: () => local, edit: v => { editing = v; },
        change: (classe, staff) => { local[classe] = { staff }; api.publish(); } };
}
(async () => {
    const shared = server();
    const a = client(shared); await wait();
    // Premier poste : le document partagé est initialisé depuis le local.
    assert.deepEqual(shared.read().mapping, initial);
    // Second poste avec d'autres affectations locales : il reçoit la
    // version partagée sans réinitialiser le document.
    const b = client(shared, { '6 1': { staff: 'Ancien' } }); await wait();
    assert.deepEqual(b.get(), initial);
    assert.deepEqual(shared.read().mapping, initial);
    // Un changement sur un poste se voit sur l'autre.
    a.change('6 2', 'Amélie'); await wait();
    assert.equal(b.get()['6 2'].staff, 'Amélie');
    assert.equal(a.cache.size, 0);
    // Pendant l'édition du paramétrage, la version distante attend.
    b.edit(true);
    a.change('6 1', 'Morgane'); await wait();
    assert.equal(b.get()['6 1'].staff, 'Guillaume');
    b.edit(false); b.api.resume(); await wait();
    assert.equal(b.get()['6 1'].staff, 'Morgane');
    // Coupure réseau : le changement reste en attente localement, puis part.
    shared.setOffline(true);
    b.change('6 1', 'J-B'); await wait();
    assert.equal(b.cache.size, 1);
    assert.equal(shared.read().mapping['6 1'].staff, 'Morgane');
    shared.setOffline(false); b.api.retry(); await wait();
    assert.equal(b.cache.size, 0);
    assert.equal(a.get()['6 1'].staff, 'J-B');
    console.log('Absences sync : initialisation sans perte, second poste, partage, édition et reprise après coupure validés.');
})().catch(error => { console.error(error); process.exitCode = 1; });
