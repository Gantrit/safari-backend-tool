import { getT } from '@/lib/i18n-server';

export default async function NotAuthorized() {
  const t = await getT();
  return <main className="login-page"><section className="login-card">
    <h1>{t.denied.title}</h1>
    <p>{t.denied.text}</p>
    <form action="/api/auth/signout" method="post"><button className="btn">{t.common.signOut}</button></form>
  </section></main>;
}
