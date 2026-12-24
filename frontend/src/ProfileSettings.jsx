import { useState } from 'react';
import { api } from './api';

const cities = ['Hyderabad', 'Bengaluru', 'Mumbai', 'Delhi', 'Pune', 'Chennai'];
const allergyOptions = ['peanut', 'shellfish', 'egg', 'dairy', 'gluten', 'soy', 'tree_nut'];

export default function ProfileSettings({ profile, token, onSave, onCancel }) {
  const [city, setCity] = useState(profile.city);
  const [address, setAddress] = useState(profile.address || '');
  const [diet, setDiet] = useState(profile.diet);
  const [budget, setBudget] = useState(profile.default_budget);
  const [allergens, setAllergens] = useState(profile.allergens || []);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  async function save(e) {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const updated = await api('/api/auth/profile', {
        method: 'PUT', token,
        body: { city, address, diet, allergens, budget: Number(budget) }
      });
      onSave(updated);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="settings-page">
      <form className="settings-card" onSubmit={save}>
        <span className="settings-eyebrow">YOUR PREFERENCES</span>
        <h1>Profile settings</h1>
        <p>Personalize your food recommendations.</p>

        <label>City
          <select value={city} onChange={e => setCity(e.target.value)}>
            {cities.map(c => <option key={c}>{c}</option>)}
          </select>
        </label>
        <label>Delivery address
          <input value={address} onChange={e => setAddress(e.target.value)} required />
        </label>
        <label>Diet
          <select value={diet} onChange={e => setDiet(e.target.value)}>
            <option value="veg">Vegetarian</option>
            <option value="nonveg">Non-vegetarian</option>
            <option value="eggetarian">Eggetarian</option>
            <option value="jain">Jain</option>
          </select>
        </label>
        <label>Default budget (₹)
          <input type="number" min="1" value={budget} onChange={e => setBudget(e.target.value)} required />
        </label>
        <fieldset>
          <legend>Food allergies</legend>
          <div className="allergy-options">
            {allergyOptions.map(a => (
              <label key={a}>
                <input type="checkbox" checked={allergens.includes(a)}
                  onChange={() => setAllergens(prev => prev.includes(a)
                    ? prev.filter(x => x !== a) : [...prev, a])} />
                {a.replace('_', ' ')}
              </label>
            ))}
          </div>
        </fieldset>
        <small>Save changes with an empty cart. Your next conversation will use these preferences.</small>
        {error && <p role="alert" className="settings-error">{error}</p>}
        <div className="settings-actions">
          <button type="button" onClick={onCancel} disabled={saving}>Cancel</button>
          <button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save changes'}</button>
        </div>
      </form>
    </main>
  );
}