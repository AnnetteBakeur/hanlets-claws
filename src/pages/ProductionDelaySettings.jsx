import { useEffect, useState } from 'react';
import { supabase } from '../supabase';

const SETTING_KEY = 'production_delay';

function normalizeDelay(value) {
  if (
    !value ||
    !['days', 'weeks'].includes(value.unit) ||
    !Number.isSafeInteger(value.min) ||
    !Number.isSafeInteger(value.max) ||
    value.min < 1 ||
    value.max < value.min
  ) {
    return null;
  }

  return { min: value.min, max: value.max, unit: value.unit };
}

export function orderContainsNails(order) {
  return order?.type === 'cart'
    ? (order.items || []).some(item => item.type !== 'gift-card')
    : ['design', 'custom', 'freestyle'].includes(order?.type);
}

export async function readProductionDelay() {
  const { data, error } = await supabase
    .from('site_settings')
    .select('value')
    .eq('key', SETTING_KEY)
    .maybeSingle();

  if (error) throw error;

  return normalizeDelay(data?.value);
}

export function formatProductionDelay(value, language = 'fr') {
  const delay = normalizeDelay(value);
  if (!delay) return '';

  const { min, max, unit } = delay;
  const fr = language === 'fr';
  const amount = min === max ? String(min) : fr ? min + ' à ' + max : min + '–' + max;
  const singular = max === 1;
  const label = fr
    ? unit === 'days' ? (singular ? 'jour' : 'jours') : (singular ? 'semaine' : 'semaines')
    : unit === 'days' ? (singular ? 'day' : 'days') : (singular ? 'week' : 'weeks');

  return amount + ' ' + label;
}

export default function ProductionDelaySettings() {
  const [minimum, setMinimum] = useState('');
  const [maximum, setMaximum] = useState('');
  const [unit, setUnit] = useState('weeks');
  const [savedDelay, setSavedDelay] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [message, setMessage] = useState('');
  const [success, setSuccess] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let cancelled = false;
    readProductionDelay()
      .then(value => {
        if (cancelled) return;
        setSavedDelay(value);
        setMinimum(value ? String(value.min) : '');
        setMaximum(value && value.max !== value.min ? String(value.max) : '');
        setUnit(value?.unit || 'weeks');
        setLoadError(false);
      })
      .catch(error => {
        console.error('Production delay loading failed:', error);
        if (!cancelled) setLoadError(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => { cancelled = true; };
  }, [retry]);

  const candidate = normalizeDelay({
    min: Number(minimum),
    max: maximum === '' ? Number(minimum) : Number(maximum),
    unit
  });
  const inputStyle = 'w-full px-4 py-3 bg-neutral-950 border border-neutral-800 rounded-lg text-neutral-100';

  async function saveDelay(event) {
    event.preventDefault();
    setMessage('');
    setSuccess(false);

    if (!candidate) {
      setMessage('Renseignez un délai minimum positif et un maximum supérieur ou égal au minimum.');
      return;
    }

    setSaving(true);
    try {
      const { error } = await supabase
        .from('site_settings')
        .upsert(
          { key: SETTING_KEY, value: candidate, updated_at: new Date().toISOString() },
          { onConflict: 'key' }
        );
      if (error) throw error;
      setSavedDelay(candidate);
      setSuccess(true);
      setMessage('Le délai de confection a bien été enregistré.');
    } catch (error) {
      console.error('Production delay saving failed:', error);
      setMessage('Impossible d’enregistrer le délai. Vérifiez votre connexion et les autorisations Supabase.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="bg-neutral-900 rounded-2xl border border-neutral-800 p-6 lg:p-8">
      <h3 className="text-xl font-medium text-neutral-50 mb-2">Délai de confection</h3>
      <p className="text-neutral-400 text-sm mb-5">
        Délai estimé à partir de la commande, hors livraison, pour les nouvelles commandes de press-on nails.
      </p>

      {loading ? (
        <p className="text-neutral-400 text-sm">Chargement…</p>
      ) : loadError ? (
        <>
          <p className="text-amber-300 text-sm mb-3">Impossible de charger le délai enregistré.</p>
          <button type="button" className="px-5 py-2 border border-neutral-600 rounded-lg" onClick={() => {
            setLoading(true);
            setRetry(value => value + 1);
          }}>Réessayer</button>
        </>
      ) : (
        <form onSubmit={saveDelay} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="text-sm space-y-2">
              <span>Minimum</span>
              <input type="number" min="1" step="1" required value={minimum}
                onChange={event => setMinimum(event.target.value)} className={inputStyle} placeholder="2" />
            </label>
            <label className="text-sm space-y-2">
              <span>Maximum (facultatif)</span>
              <input type="number" min={minimum || '1'} step="1" value={maximum}
                onChange={event => setMaximum(event.target.value)} className={inputStyle} placeholder="3" />
            </label>
            <label className="text-sm space-y-2">
              <span>Unité</span>
              <select value={unit} onChange={event => setUnit(event.target.value)} className={inputStyle}>
                <option value="days">Jours</option>
                <option value="weeks">Semaines</option>
              </select>
            </label>
          </div>
          <p className="text-neutral-400 text-sm">
            Laissez le maximum vide pour un délai unique.
          </p>
          <div className="border border-neutral-700 rounded-lg p-4 text-sm">
            <p className="text-neutral-400">Délai actuellement enregistré</p>
            <p className="text-neutral-100 font-medium mt-1">
              {formatProductionDelay(savedDelay) || 'Aucun délai renseigné'}
            </p>
            {candidate && (
              <p className="text-neutral-400 mt-2">Aperçu : {formatProductionDelay(candidate)}</p>
            )}
          </div>
          {message && (
            <p role="status" className={success ? 'text-green-400 text-sm' : 'text-amber-300 text-sm'}>
              {message}
            </p>
          )}
          <button type="submit" disabled={saving || !candidate}
            className="px-6 py-3 bg-neutral-50 text-neutral-950 rounded-full text-sm font-medium disabled:opacity-50">
            {saving ? 'Enregistrement…' : 'Enregistrer le délai'}
          </button>
        </form>
      )}
    </section>
  );
}
