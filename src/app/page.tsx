import Link from "next/link";

const tools = [
  { id: "chat", number: "01", title: "Chat", description: "Ask questions and explore ideas with an AI assistant.", formats: "TEXT · DOCUMENTS", icon: "chat" },
  { id: "ocr", number: "02", title: "Document OCR", description: "Extract readable text from images and PDF files.", formats: "PDF · JPG · PNG", icon: "document" },
  { id: "stt", number: "03", title: "Speech to text", description: "Turn your audio recordings into text in a few steps.", formats: "AUDIO · TURBO", icon: "audio" },
];

function ToolIcon({ name }: { name: string }) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{name === "chat" ? <><path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5 8 8 0 0 1-3.3-.7L5 19.5l1.2-3.6A7.5 7.5 0 1 1 20 11.5Z"/><path d="M9 11.5h.01M12.5 11.5h.01M16 11.5h.01" strokeWidth="2.5"/></> : name === "document" ? <><path d="M6 3.5h8l4 4V20H6z"/><path d="M14 3.5V8h4M9 12h6M9 15.5h6"/></> : <><path d="M12 3v18M8 7v10M4 10v4M16 7v10M20 10v4"/></>}</svg>;
}

export default function Home() {
  return <main className="landing">
    <nav className="top"><Link className="brand" href="/" aria-label="AI Playground home"><span className="brand-mark" aria-hidden="true"><span/><span/><span/><span/></span><span>playground<span className="brand-period">.</span></span></Link><div className="nav-right"><a className="nav-link" href="#tools">Explore tools</a><Link className="nav-button" href="/workbench">Open workspace <span aria-hidden="true">↗</span></Link></div></nav>
    <section className="hero"><div className="hero-copy"><div className="hero-tag"><span/> A PERSONAL AI WORKSPACE</div><h1>One place for<br/><em>better thinking.</em></h1><p className="intro">Bring your questions, documents, and audio together. Three thoughtful tools to help you get from input to insight.</p><div className="hero-actions"><Link className="primary" href="/workbench">Explore the workspace <span aria-hidden="true">↗</span></Link><a className="secondary" href="#tools">Meet the tools <span aria-hidden="true">↓</span></a></div><p className="hint"><span className="hint-dot"/> A personal project · Private workspace</p></div>
      <div className="hero-visual" aria-label="Illustration of the three playground tools"><div className="visual-top"><span>THE PLAYGROUND</span><span>THREE TOOLS / ONE SPACE</span></div><div className="visual-content"><div className="visual-window"><div className="window-top"><span className="window-dots"><i/><i/><i/></span><span>WORKSPACE PREVIEW</span><span>✳</span></div><div className="window-body"><div className="window-title">What are we<br/><em>working on?</em></div><p>Pick a tool and start exploring.</p><div className="preview-rows">{tools.map(tool => <div className="preview-row" key={tool.id}><span className={`preview-icon ${tool.id}`}><ToolIcon name={tool.icon}/></span><span><b>{tool.title}</b><small>{tool.formats}</small></span><span className="row-arrow">↗</span></div>)}</div></div></div><div className="visual-caption">A LITTLE MORE CLARITY,<br/>ONE STEP AT A TIME.</div></div><div className="visual-bottom"><span>MADE FOR EXPLORING</span><span>✳</span></div></div>
    </section>
    <section className="services" id="tools"><div className="section-heading"><div><span className="section-label">THE TOOLKIT</span><h2>A little help goes a long way.</h2></div><p>Choose what you’re working with.<br/>Each tool has its own space.</p></div><div className="service-list">{tools.map(tool => <Link className="service-row" href={`/workbench/${tool.id}`} key={tool.id}><div className={`service-icon ${tool.id}`}><ToolIcon name={tool.icon}/></div><div className="service-title"><span>{tool.formats}</span><h3>{tool.title}</h3></div><p>{tool.description}</p><span className="service-arrow" aria-hidden="true">↗</span></Link>)}</div></section>
    <section className="closing"><div><span className="section-label">READY WHEN YOU ARE</span><h2>Start with something.</h2><p>A question, a document, or a recording — take it from there.</p></div><Link className="primary" href="/workbench">Open workspace <span aria-hidden="true">↗</span></Link></section><footer><span>© AI PLAYGROUND</span><span>A PERSONAL PROJECT, MADE TO EXPLORE.</span></footer>
  </main>;
}
