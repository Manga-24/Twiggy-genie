import { useState } from 'react';
import { api } from './api';

const cities = ['Hyderabad', 'Bengaluru', 'Mumbai', 'Delhi', 'Pune', 'Chennai'];
const allergyOptions = ['peanut', 'tree_nut', 'dairy', 'egg', 'gluten', 'soy', 'shellfish'];

export default function Auth({ onLogin }) {
    const [signup, setSignup] = useState(false);
    const [form, setForm] = useState({
        email: '', password: '', address: '', city: 'Hyderabad',
        diet: 'veg', allergens: [], budget: 500
    });
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(false);

    function change(e) {
        setForm({ ...form, [e.target.name]: e.target.value });
    }

    function toggleAllergen(value) {
        setForm(prev => ({ ...prev, allergens: prev.allergens.includes(value)
            ? prev.allergens.filter(a => a !== value)
            : [...prev.allergens, value] }));
    }

    async function submit(e) {
        e.preventDefault();
        setError('');
        setLoading(true);
        try {
            const body = signup
                ? { ...form, budget: Number(form.budget) }
                : { email: form.email, password: form.password };
            const data = await api(`/api/auth/${signup ? 'signup' : 'login'}`, {
                method: 'POST', body
            });
            onLogin(data.token);
        } catch (err) {
            setError(err.message);
        } finally {
            setLoading(false);
        }
    }

    return (
        <div className="auth-card">
            <h1>🍽️ Twiggy Genie</h1>
            <p>Your personal AI food assistant</p>
            <h2>{signup ? 'Create account' : 'Welcome back'}</h2>
            <form onSubmit={submit}>
                <label>Email<input type="email" name="email" value={form.email} onChange={change} required /></label>
                <label>Password<input type="password" name="password" value={form.password} onChange={change} minLength={signup ? 8 : undefined} required /></label>
                {signup && <>
                    <label>Delivery address<input name="address" value={form.address} onChange={change} required /></label>
                    <label>City<select name="city" value={form.city} onChange={change}>
                        {cities.map(city => <option key={city}>{city}</option>)}
                    </select></label>
                    <label>Diet<select name="diet" value={form.diet} onChange={change}>
                        <option value="veg">Vegetarian</option>
                        <option value="nonveg">Non-vegetarian</option>
                        <option value="jain">Jain</option>
                        <option value="eggetarian">Eggetarian</option>
                    </select></label>
                    <p>Food allergies</p>
                    <div className="allergy-options">
                        {allergyOptions.map(a => <label key={a}>
                            <input type="checkbox" checked={form.allergens.includes(a)} onChange={() => toggleAllergen(a)} /> {a}
                        </label>)}
                    </div>
                    <label>Default budget (₹)<input type="number" name="budget" min="1" value={form.budget} onChange={change} required /></label>
                </>}
                {error && <p className="error">{error}</p>}
                <button disabled={loading}>{loading ? 'Please wait...' : signup ? 'Sign up' : 'Log in'}</button>
            </form>
            <button className="secondary" onClick={() => { setSignup(!signup); setError(''); }}>
                {signup ? 'Already have an account? Log in' : 'New here? Create account'}
            </button>
        </div>
    );
}