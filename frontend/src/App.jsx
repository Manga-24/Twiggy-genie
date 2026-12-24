import { useEffect, useState } from 'react';
import Auth from './auth';
import Chat from './chat';
import { api } from './api';
import './App.css';
import ProfileSettings from './ProfileSettings';

export default function App() {
    const [settingsOpen, setSettingsOpen] = useState(false);
    const [token, setToken] = useState(() => sessionStorage.getItem('twiggyToken'));
    const [profile, setProfile] = useState(null);
    const [error, setError] = useState('');

    useEffect(() => {
        if (!token) return;
        let cancelled = false;
        api('/api/auth/profile', { token })
            .then(data => { if (!cancelled) setProfile(data); })
            .catch(err => { if (!cancelled) setError(err.message); });
        return () => { cancelled = true; };
    }, [token]);

    function login(t) {
        sessionStorage.setItem('twiggyToken', t);
        setError('');
        setToken(t);
    }

    function logout() {
        sessionStorage.removeItem('twiggyToken');
        setToken(null);
        setProfile(null);
        setError('');
    }

    if (!token) return <Auth onLogin={login} />;
    if (profile && settingsOpen) {
  return <ProfileSettings
    profile={profile}
    token={token}
    onCancel={() => setSettingsOpen(false)}
    onSave={updated => {
      setProfile(updated);
      setSettingsOpen(false);
    }}
  />;
}
if (profile) {
  return <Chat token={token} profile={profile}
    onLogout={logout}
    onSettings={() => setSettingsOpen(true)} />;
}

    return <main>
        <h1>Twiggy Genie</h1>
        <button onClick={logout}>Logout</button>
        <p>{error || 'Loading profile...'}</p>
    </main>;
}