// Synchronisation Firestore des affectations AED/classes des absences.
// Le localStorage reste la copie de secours : sans Firebase, l'outil
// continue de fonctionner exactement comme avant, en local.
(function (root) {
    const copy = value => JSON.parse(JSON.stringify(value));

    function valid(mapping) {
        return !!mapping && typeof mapping === 'object' && !Array.isArray(mapping) &&
            Object.keys(mapping).length > 0 &&
            Object.entries(mapping).every(([classe, valeur]) =>
                classe.trim() !== '' && valeur && typeof valeur === 'object' &&
                !Array.isArray(valeur) && typeof valeur.staff === 'string' &&
                valeur.staff.trim() !== '');
    }

    function start({ db, storage, getMapping, applyMapping, isEditing, status }) {
        const ref = db.collection('viescohub_data').doc('absences_team_mapping');
        const pendingKey = 'absences_teamMappingPending';
        const notify = typeof status === 'function' ? status : function () {};
        let revision = null, pending = null, busy = false, latest = null;
        let connected = false, connecting = false, listening = false;
        try { pending = JSON.parse(storage.getItem(pendingKey)); } catch (_) { /* Cache absent ou illisible. */ }
        if (pending && !valid(pending)) pending = null;
        const persist = () => {
            try {
                if (pending) storage.setItem(pendingKey, JSON.stringify(pending));
                else storage.removeItem(pendingKey);
            } catch (_) { /* Le localStorage principal reste la copie de secours. */ }
        };

        function receive(doc) {
            latest = doc;
            if (!doc || !valid(doc.mapping) || !Number.isInteger(doc.revision)) {
                notify('Affectations partagées indisponibles. Vos affectations locales sont conservées.');
                return;
            }
            if (pending || busy || (isEditing && isEditing())) return;
            revision = doc.revision;
            if (JSON.stringify(getMapping()) !== JSON.stringify(doc.mapping)) {
                applyMapping(copy(doc.mapping));
            }
        }

        async function flush() {
            if (!pending || busy || !connected) return;
            busy = true;
            const sent = copy(pending);
            try {
                await db.runTransaction(async transaction => {
                    const doc = await transaction.get(ref);
                    if (doc.exists && !valid(doc.data().mapping)) {
                        throw new Error('Document partagé illisible : affectations locales conservées.');
                    }
                    const nextRevision = doc.exists && Number.isInteger(doc.data().revision)
                        ? doc.data().revision + 1 : 1;
                    transaction.set(ref, { mapping: sent, revision: nextRevision });
                    revision = nextRevision;
                });
                if (JSON.stringify(pending) === JSON.stringify(sent)) pending = null;
                persist();
            } catch (error) {
                notify(`Synchronisation des affectations impossible : ${error.message} Copie locale conservée.`);
                busy = false;
                return;
            }
            busy = false;
            if (pending) flush();
            else if (latest && latest.revision > revision) receive(latest);
        }

        function publish() {
            const mapping = copy(getMapping());
            if (!valid(mapping)) { notify('Affectations invalides : partage annulé.'); return; }
            pending = mapping;
            persist();
            if (!connected) connect();
            else flush();
        }

        async function connect() {
            if (connecting || connected) return;
            connecting = true;
            try {
                // Premier chargement : si le document partagé n'existe pas
                // encore, on l'initialise depuis les affectations déjà
                // présentes sur ce poste (localStorage). La transaction
                // évite qu'un second poste écrase cette initialisation.
                const seed = copy(getMapping());
                if (!valid(seed)) throw new Error('Affectations locales invalides');
                await db.runTransaction(async transaction => {
                    const doc = await transaction.get(ref);
                    if (!doc.exists) transaction.set(ref, { mapping: seed, revision: 1 });
                });
                connected = true;
                if (!listening) {
                    listening = true;
                    ref.onSnapshot({ includeMetadataChanges: true }, snapshot => {
                        if (snapshot.metadata.hasPendingWrites || snapshot.metadata.fromCache) return;
                        if (snapshot.exists) receive(snapshot.data());
                    }, error => {
                        connected = false;
                        listening = false;
                        notify(`Synchronisation des affectations indisponible : ${error.message}. Copie locale conservée.`);
                    });
                }
                if (pending) flush();
            } catch (error) {
                notify(`Connexion aux affectations partagées impossible : ${error.message}. Les absences restent utilisables localement.`);
            } finally {
                connecting = false;
            }
        }
        connect();
        return {
            publish,
            retry: () => !connected ? connect() : flush(),
            resume: () => { if (latest) receive(latest); }
        };
    }
    root.AbsencesTeamSync = { start, valid };
})(typeof window === 'undefined' ? globalThis : window);
