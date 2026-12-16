// Édition directe des documents Vie Scolaire sur le site.
// - « Modifier le document » rend le contenu éditable sur place (clic dans
//   le texte, comme dans un traitement de texte).
// - « Valider » enregistre la version modifiée : partagée via Firebase
//   (document viescohub_data/documents_<page>) pour tous les postes, avec
//   copie locale de secours si Firebase est injoignable.
// - « Modèle d'origine » efface la version modifiée et revient au document
//   du site, pour tous les postes.
(function () {
    'use strict';

    var pageName = (location.pathname.split('/').pop() || 'document').replace('.html', '');
    var storageKey = 'viescoHub_docEdit_' + pageName;
    var docId = 'documents_' + pageName;
    var editing = false;
    var originalHtml = null;

    function root() {
        return document.querySelector('.a4-page') || document.querySelector('main') || document.body;
    }

    function db() {
        return (window.firebase && firebase.firestore) ? firebase.firestore() : null;
    }

    function applyHtml(html) {
        if (!editing) root().innerHTML = html;
    }

    function loadShared() {
        var firestore = db();
        if (!firestore) return;
        firestore.collection('viescohub_data').doc(docId).onSnapshot(function (doc) {
            if (doc.exists && doc.data().html) {
                applyHtml(doc.data().html);
                try { localStorage.setItem(storageKey, doc.data().html); } catch (e) { /* ignore */ }
                updateRestore();
            }
        }, function () { /* hors ligne : la copie locale suffit */ });
    }

    function setEditing(on) {
        editing = on;
        var el = root();
        el.contentEditable = on ? 'true' : 'false';
        el.style.outline = on ? '3px dashed #06b6d4' : '';
        el.style.outlineOffset = on ? '6px' : '';
        document.getElementById('docEditToggle').style.display = on ? 'none' : '';
        document.getElementById('docEditValidate').style.display = on ? '' : 'none';
        document.getElementById('docEditCancel').style.display = on ? '' : 'none';
        if (on) el.focus();
    }

    function validate() {
        var html = root().innerHTML;
        try { localStorage.setItem(storageKey, html); } catch (e) { /* ignore */ }
        setEditing(false);
        updateRestore();
        var firestore = db();
        if (firestore) {
            firestore.collection('viescohub_data').doc(docId)
                .set({ html: html, updatedAt: new Date().toISOString() })
                .then(function () { flash('Document enregistré et partagé ✓'); })
                .catch(function () { flash('Enregistré sur ce poste seulement (Firebase injoignable)'); });
        } else {
            flash('Enregistré sur ce poste seulement');
        }
    }

    function cancel() {
        if (originalHtml !== null) root().innerHTML = originalHtml;
        setEditing(false);
        loadSharedOnce();
    }

    function loadSharedOnce() {
        var saved = null;
        try { saved = localStorage.getItem(storageKey); } catch (e) { /* ignore */ }
        if (saved) applyHtml(saved);
    }

    function restoreOriginal() {
        if (!confirm("Revenir au modèle d'origine ? La version modifiée sera effacée pour tous les postes.")) return;
        localStorage.removeItem(storageKey);
        var firestore = db();
        var done = function () { location.reload(); };
        if (firestore) {
            firestore.collection('viescohub_data').doc(docId).delete().then(done).catch(done);
        } else done();
    }

    function updateRestore() {
        var btn = document.getElementById('docEditRestore');
        if (btn) btn.style.display = localStorage.getItem(storageKey) ? '' : 'none';
    }

    function flash(message) {
        var el = document.getElementById('docEditFlash');
        el.textContent = message;
        el.style.display = '';
        setTimeout(function () { el.style.display = 'none'; }, 3500);
    }

    function buildToolbar() {
        var bar = document.createElement('div');
        bar.className = 'no-print';
        bar.style.cssText = 'position:fixed;bottom:16px;right:16px;z-index:200;display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end;align-items:center;';
        var btnStyle = 'background:#1e293b;color:#e2e8f0;border:1px solid #475569;border-radius:10px;padding:10px 14px;font:600 14px Arial,sans-serif;cursor:pointer;box-shadow:0 4px 14px rgba(0,0,0,.4);';

        var flashEl = document.createElement('span');
        flashEl.id = 'docEditFlash';
        flashEl.style.cssText = 'background:#164e63;color:#e0f2fe;border-radius:10px;padding:10px 14px;font:600 14px Arial,sans-serif;display:none;';

        var toggle = document.createElement('button');
        toggle.id = 'docEditToggle';
        toggle.textContent = '✏️ Modifier le document';
        toggle.style.cssText = btnStyle;
        toggle.onclick = function () { originalHtml = root().innerHTML; setEditing(true); };

        var validateBtn = document.createElement('button');
        validateBtn.id = 'docEditValidate';
        validateBtn.textContent = '✓ Valider';
        validateBtn.style.cssText = btnStyle + 'background:#0891b2;border-color:#06b6d4;color:#fff;display:none;';
        validateBtn.onclick = validate;

        var cancelBtn = document.createElement('button');
        cancelBtn.id = 'docEditCancel';
        cancelBtn.textContent = 'Annuler';
        cancelBtn.style.cssText = btnStyle + 'display:none;';
        cancelBtn.onclick = cancel;

        var restore = document.createElement('button');
        restore.id = 'docEditRestore';
        restore.textContent = "↩ Modèle d'origine";
        restore.style.cssText = btnStyle;
        restore.onclick = restoreOriginal;

        bar.appendChild(flashEl);
        bar.appendChild(toggle);
        bar.appendChild(validateBtn);
        bar.appendChild(cancelBtn);
        bar.appendChild(restore);
        document.body.appendChild(bar);
        updateRestore();
    }

    document.addEventListener('DOMContentLoaded', function () {
        loadSharedOnce();
        buildToolbar();
        loadShared();
    });
})();
