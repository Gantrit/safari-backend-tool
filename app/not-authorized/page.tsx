export default function NotAuthorized() {
  return <main className="login-page"><section className="login-card">
    <h1>Kein Zugang</h1>
    <p>Diese E-Mail ist nicht im Team freigeschaltet. Bitte wende dich an Tan.</p>
    <form action="/api/auth/signout" method="post"><button className="btn">Abmelden</button></form>
  </section></main>;
}
