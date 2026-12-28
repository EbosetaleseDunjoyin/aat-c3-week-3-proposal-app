'use client';
export default function Failed() {
  return (
    <main className="login"><div>
      <p className="brand">Koya Talent</p>
      <h1>The proposal did not load</h1>
      <p>This is a problem on our side. Reload the page in a minute to try again.</p>
      <button onClick={() => location.reload()}>Reload</button>
    </div></main>
  );
}
