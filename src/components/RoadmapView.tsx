import {bookMeta,chapters,exercises,partGroups} from '../lib/bookData';
export function RoadmapView(){
  return <main className="bb-main">
    <div className="bb-chapter-eyebrow">Reader’s guide · v{bookMeta.specVersion}</div>
    <h1 className="bb-chapter-title">About this edition</h1>
    <div className="bb-prose">
      <p>This independent open-source guide (<a href={bookMeta.bookRepository} target="_blank" rel="noopener noreferrer">GitHub</a>) follows the <a href={bookMeta.repository} target="_blank" rel="noopener noreferrer">Blood language project</a>. Blood is in pre-alpha. Check your version when the compiler disagrees with an example.</p>
      <h2 className="bb-h2">Two ways to read</h2>
      <p>Use All lessons to follow the full sequence across {partGroups.length} chapters ({chapters.length} lessons). Switch the contents panel to Core path for {chapters.length-exercises.length} core lessons. Each core lesson links to related practice where available.</p>
      <p>Use ← and → to turn pages, / to search, and Ctrl + Enter to check an edit. Focus Read hides the section list. Your notes, preferences and drafts stay in this browser, and you can export notes from each lesson.</p>
      <h2 className="bb-h2">What the feedback means</h2>
      <p>A checkmark records a matching practice edit. Quizzes explain decisions independently. Diagrams, diagnostic examples and timelines illustrate a concept. Browser lint looks for common patterns and cannot prove a program correct.</p>
      <p>Run <code>blood check</code> for package checks and <code>blood test</code> for tests. The optional local playground connection only checks trusted code. See <a href="#ch/installation">installation</a> to get started.</p>
      <h2 className="bb-h2">What comes next</h2>
      <p>Future work includes compiler-generated traces, testing more examples against new releases, and expanding WebAssembly support for host-effect snippets. You can run standard-library examples right now in the <a href="#playground">playground</a> or explore diagnostics in the <a href="#errors">error lab</a>.</p>
    </div>
  </main>
}
