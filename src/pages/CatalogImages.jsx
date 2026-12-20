import { useState } from 'react';
import { supabase } from '../supabase';

const BUCKET = 'catalog-images';
const KEYS = ['gallery', 'designs'];
const MIME_EXTENSIONS = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp',
  'image/gif': 'gif', 'image/avif': 'avif',
};

function isInlineImage(value) {
  return typeof value === 'string' && value.startsWith('data:image/');
}

function decodeImage(value) {
  const match = /^data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/i.exec(value);
  if (!match) throw new Error('Format d’image intégrée non reconnu.');
  const mime = match[1].toLowerCase();
  if (!MIME_EXTENSIONS[mime]) throw new Error(`Format non pris en charge : ${mime}`);
  const binary = atob(match[2]);
  const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
  if (!bytes.length) throw new Error('Image vide.');
  return new Blob([bytes], { type: mime });
}

async function sha256(blob) {
  const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

// Les noms dépendent du contenu : une photo modifiée reçoit une URL différente.
// Aucun fichier existant n'est écrasé ni supprimé.
export async function uploadCatalogImage(value, folder) {
  if (!isInlineImage(value)) return value;
  if (!KEYS.includes(folder)) throw new Error('Dossier catalogue invalide.');
  const blob = decodeImage(value);
  const hash = await sha256(blob);
  const path = `${folder}/${hash}.${MIME_EXTENSIONS[blob.type]}`;
  const storage = supabase.storage.from(BUCKET);
  const { error } = await storage.upload(path, blob, {
    contentType: blob.type,
    cacheControl: '31536000',
    upsert: false,
  });
  const url = storage.getPublicUrl(path).data.publicUrl;

  // Même en cas de doublon (ou de réponse d'upload incertaine), on ne réutilise
  // une URL que si son fichier public est accessible et identique à l'original.
  let response;
  try { response = await fetch(url, { cache: 'no-store' }); }
  catch { throw new Error(error?.message || 'Impossible de vérifier la photo publique.'); }
  if (!response.ok) throw new Error(error?.message || `Vérification de la photo : HTTP ${response.status}`);
  if (await sha256(await response.blob()) !== hash) {
    throw new Error('Le contenu du fichier transféré ne correspond pas à l’original.');
  }
  return url;
}

async function readCatalog() {
  const { data: userData, error: authError } = await supabase.auth.getUser();
  if (authError || !userData?.user) throw new Error('Connecte-toi à l’admin avant de continuer.');
  const { data, error } = await supabase.from('site_settings')
    .select('key,value,updated_at').in('key', KEYS);
  if (error) throw error;
  if (!Array.isArray(data) || data.length !== 2) throw new Error('Les deux entrées du catalogue sont nécessaires.');
  const rows = KEYS.map(key => {
    const row = data.find(item => item.key === key);
    if (!row || !Array.isArray(row.value) || !Object.hasOwn(row, 'updated_at')) {
      throw new Error(`Données inattendues pour ${key}. Aucune modification effectuée.`);
    }
    return row;
  });
  if (rows[0].value.some(image => typeof image !== 'string')) throw new Error('Une image de galerie a un format inattendu.');
  if (rows[1].value.some(design => !design || typeof design !== 'object' || Array.isArray(design) || (design.image != null && typeof design.image !== 'string'))) {
    throw new Error('Un design a un format inattendu.');
  }
  return rows;
}

function countInline(rows) {
  return rows[0].value.filter(isInlineImage).length + rows[1].value.filter(design => isInlineImage(design.image)).length;
}

async function prepareCatalog(rows, onProgress) {
  let done = 0;
  const replace = async (value, folder) => {
    if (!isInlineImage(value)) return value;
    const url = await uploadCatalogImage(value, folder);
    onProgress(++done);
    return url;
  };
  const gallery = [];
  for (const image of rows[0].value) gallery.push(await replace(image, 'gallery'));
  const designs = [];
  for (const design of rows[1].value) {
    designs.push(isInlineImage(design.image)
      ? { ...design, image: await replace(design.image, 'designs') }
      : { ...design });
  }
  return [{ ...rows[0], value: gallery }, { ...rows[1], value: designs }];
}

function dollarQuote(value, base = 'catalog_value') {
  const text = String(value);
  let n = 0;
  let tag;
  do { tag = `$${base}_${n++}$`; } while (text.includes(tag));
  return `${tag}${text}${tag}`;
}

function makeCommitSql(rows) {
  // Conditions sur les dates de modification : une édition concurrente entraîne
  // l'annulation des deux mises à jour (un bloc DO est atomique).
  const updates = rows.map(row => {
    const value = dollarQuote(JSON.stringify(row.value));
    const timestamp = row.updated_at == null ? 'NULL' : dollarQuote(row.updated_at, 'catalog_date');
    return `  UPDATE public.site_settings\n  SET value = ${value}, updated_at = clock_timestamp()\n  WHERE key = '${row.key}' AND updated_at IS NOT DISTINCT FROM ${timestamp};\n  GET DIAGNOSTICS changed = ROW_COUNT;\n  IF changed <> 1 THEN RAISE EXCEPTION 'Le catalogue a change depuis la sauvegarde : ${row.key}. Migration annulee.'; END IF;`;
  }).join('\n\n');
  const body = `DECLARE\n  changed integer;\nBEGIN\n${updates}\nEND;`;
  return `-- Catalogue Annette Bakeur : activation des nouvelles URL\n-- Ne lancer qu'apres verification des photos et sauvegarde du catalogue.\nDO ${dollarQuote(body, 'catalog_commit')};\n\nSELECT key, pg_size_pretty(octet_length(value::text)::bigint) AS taille\nFROM public.site_settings\nWHERE key IN ('gallery', 'designs')\nORDER BY key;\n`;
}

function downloadText(filename, content, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

const buttonStyle = 'px-4 py-3 bg-neutral-50 text-neutral-950 rounded-full text-sm font-medium disabled:opacity-40';

export default function CatalogImageMigration() {
  const [snapshot, setSnapshot] = useState(null);
  const [backupConfirmed, setBackupConfirmed] = useState(false);
  const [prepared, setPrepared] = useState(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(0);
  const [error, setError] = useState('');
  const total = snapshot ? countInline(snapshot) : 0;

  async function loadBackup() {
    setBusy(true); setError(''); setPrepared(null); setSnapshot(null); setBackupConfirmed(false); setDone(0);
    try {
      const rows = await readCatalog();
      setSnapshot(rows);
    } catch (e) { setError(e.message || String(e)); }
    finally { setBusy(false); }
  }
  function downloadBackup() {
    downloadText('sauvegarde-catalogue-annette-bakeur.json', JSON.stringify({ savedAt: new Date().toISOString(), rows: snapshot }, null, 2), 'application/json');
  }
  async function transfer() {
    setBusy(true); setError(''); setDone(0); setPrepared(null);
    try {
      const rows = await prepareCatalog(snapshot, setDone);
      if (countInline(rows) !== 0) throw new Error('Il reste des photos intégrées.');
      setPrepared(rows);
    } catch (e) { setError(e.message || String(e)); }
    finally { setBusy(false); }
  }

  // Cet écran temporaire n'est jamais affiché dans la version de production.
  if (!import.meta.env.DEV) return null;

  const examples = prepared ? prepared.flatMap(row => row.key === 'gallery'
    ? row.value : row.value.map(design => design.image)).filter(url => typeof url === 'string' && url.includes('/catalog-images/')).slice(0, 6) : [];

  return (
    <section className="bg-neutral-900 rounded-2xl border border-neutral-800 p-6 space-y-4 text-neutral-100">
      <h3 className="font-serif text-xl">Migration des photos du catalogue</h3>
      <p className="text-neutral-400 text-sm">Outil local temporaire. Aucune commande ni photo cliente n'est lue ou modifiée. Les données du catalogue en production restent inchangées jusqu'à l'exécution manuelle du script SQL.</p>
      <button className={buttonStyle} onClick={loadBackup} disabled={busy}>{busy && !snapshot ? 'Lecture…' : '1. Lire le catalogue'}</button>
      {snapshot && <div className="space-y-3">
        <p className="text-sm">{snapshot[0].value.length} photos de galerie · {snapshot[1].value.length} designs · {total} photos intégrées à transférer</p>
        <button className={buttonStyle} disabled={busy} onClick={downloadBackup}>2. Télécharger la sauvegarde JSON</button>
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={backupConfirmed} disabled={busy} onChange={event => setBackupConfirmed(event.target.checked)} /> J'ai vérifié que la sauvegarde JSON est bien enregistrée sur mon ordinateur.</label>
        <button className={buttonStyle} onClick={transfer} disabled={busy || !backupConfirmed || total === 0}>{busy ? `Transfert et vérification : ${done} / ${total}` : '3. Transférer et vérifier les photos'}</button>
        {total === 0 && <p className="text-sm text-neutral-400">Aucune photo intégrée à transférer.</p>}
      </div>}
      {error && <p role="alert" className="text-sm text-red-300">{error} — Le catalogue en production n'a pas été modifié. Tu peux conserver la sauvegarde et réessayer après correction.</p>}
      {prepared && <div className="space-y-3">
        <p role="status" className="text-green-300 text-sm">{done} / {total} photos vérifiées, octet pour octet. Le catalogue en ligne n'a pas été modifié.</p>
        <div className="grid grid-cols-3 gap-2">{examples.map((url, index) => <img key={`${url}-${index}`} src={url} alt={`Photo transférée ${index + 1}`} className="w-full aspect-square object-cover rounded" />)}</div>
        <button className={buttonStyle} onClick={() => downloadText('migration-catalogue.sql', makeCommitSql(prepared), 'text/plain')}>4. Télécharger le script SQL de migration</button>
        <p className="text-sm text-amber-300">Ne lance pas encore le script. Garde-le pour l'étape d'activation, après les vérifications.</p>
      </div>}
    </section>
  );
}
