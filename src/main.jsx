import { Component, StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
import './reading.css';
import App from './App';
import { SCENES, LETTER, CODA } from './content';

function Reader({ onEnter }) {
  return <main className="sea-reader">
    <header>
      <span>星海来信 · 静读版</span>
      <h1>在蓝色星海里，<br />认真遇见你</h1>
      <nav aria-label="章节">
        {SCENES.map(scene => <a key={scene.id} href={'#' + scene.id}>{scene.label}</a>)}
      </nav>
      {onEnter && <button onClick={onEnter}>进入三维星海 ↗</button>}
    </header>
    {SCENES.map(scene => <section key={scene.id} id={scene.id}>
      <h2>{scene.label}</h2>
      {scene.lines.map((line, i) => <p key={i}>{line.text}</p>)}
      {scene.id === 'crystal' && <article>
        <p>{LETTER.salutation}</p>
        {LETTER.paragraphs.map((line, i) => line === LETTER.emphasis ?
          <strong key={i}>{line}</strong> : <p key={i}>{line}</p>)}
        <p className="signature">{LETTER.sign}</p>
      </article>}
    </section>)}
    <footer>{CODA} <a href="#root">回到开头 ↑</a></footer>
  </main>;
}

class CanvasBoundary extends Component {
  state = { failed:false };
  static getDerivedStateFromError() { return {failed:true}; }
  render() { return this.state.failed ? <Reader /> : this.props.children; }
}

function Experience() {
  const [reading, setReading] = useState(() =>
    matchMedia('(prefers-reduced-motion: reduce)').matches ||
    SCENES.some(scene => location.hash === '#' + scene.id) ||
    !window.WebGL2RenderingContext || !document.createElement('canvas').getContext('webgl2')
  );
  function switchMode(value) {
    history.replaceState(null, '', location.pathname + location.search);
    window.scrollTo(0, 0);
    setReading(value);
  }
  if (reading) return <Reader onEnter={() => switchMode(false)} />;
  return <CanvasBoundary>
    <button className="read-instead" onClick={() => switchMode(true)}>静读版</button>
    <App />
  </CanvasBoundary>;
}

createRoot(document.getElementById('root')).render(<StrictMode><Experience /></StrictMode>);
