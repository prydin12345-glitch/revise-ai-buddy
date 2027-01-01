/** The public home page. Styles: src/styles/home-page.css. */
import { useNavigate } from "react-router-dom";
import { Menu, User } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { ExamExamples } from "@/components/landing/ExamExamples";
import "@/styles/home-page.css";

const SECTIONS: Array<[string, string]> = [
  ["Levels", "levels"],
  ["Features", "features"],
];

const LEVELS = [
  { name: "GCSE", about: "Core subjects and short topic tests.", questions: [<>Solve 3(<i>x</i> − 2) = 15</>, "Why do seasons change?", "Describe the main character"] },
  { name: "A-level", about: "Longer questions, essays and data.", questions: [<>Differentiate <i>x</i>³ − 4<i>x</i></>, "Explain how a vaccine works", "Compare two sources"] },
];

const FEATURES = [
  ["Focused revision", "Choose a topic for a quiz or use a supported exam profile for a mock."],
  ["Proper answer tools", "A maths keyboard, graphs to draw, tables to fill and passages to read."],
  ["Marks for your working", "Where the mark scheme allows, correct steps can earn partial credit."],
  ["Timed or untimed", "Work against the clock, or take as long as you need."],
  ["Save and return", "Leave an exam half-finished and carry on later."],
  ["Know what is next", "Scores by topic show where to spend your time."],
];

const LandingPage = () => {
  const navigate = useNavigate();
  const signUp = () => navigate("/auth?mode=signup");
  const logIn = () => navigate("/auth?mode=login");
  const goTo = (id: string) => document.getElementById(id)?.scrollIntoView({
    behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
  });

  return (
    <div className="home-page">
      <header className="home-bar">
        <button type="button" className="home-logo" onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}>Examly</button>
        <nav className="home-links" aria-label="Main">
          {SECTIONS.map(([label, id]) => <button key={id} type="button" onClick={() => goTo(id)}>{label}</button>)}
        </nav>
        <div className="home-bar-end">
          {/* Not modal: a modal menu locks scrolling, which would move this sticky bar. */}
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger className="home-icon-button home-menu-button" aria-label="Menu"><Menu aria-hidden="true" /></DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="home-menu">
              {SECTIONS.map(([label, id]) => <DropdownMenuItem key={id} onSelect={() => goTo(id)}>{label}</DropdownMenuItem>)}
            </DropdownMenuContent>
          </DropdownMenu>
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger className="home-icon-button home-account-button" aria-label="Account"><User aria-hidden="true" /></DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="home-menu home-account-menu">
              <DropdownMenuLabel>You need a free account to create and take exams.</DropdownMenuLabel>
              <DropdownMenuItem className="home-menu-main" onSelect={signUp}>Create account</DropdownMenuItem>
              <DropdownMenuItem onSelect={logIn}>Log in</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem asChild><a href="mailto:hello@examly.app">Help and contact</a></DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      <main>
        <div className="home-wrap home-intro">
          <h1>GCSE and A-level revision</h1>
          <p>Practise independently with original UK topic quizzes and mock exams for selected papers.</p>
        </div>

        <ExamExamples />

        <section id="levels" className="home-wrap home-section">
          <h2>Choose your level</h2>
          <div className="home-levels">
            {LEVELS.map(level => (
              <div key={level.name}>
                <h3>{level.name}</h3>
                <p>{level.about}</p>
                <ul>{level.questions.map((question, i) => <li key={i}>{question}</li>)}</ul>
              </div>
            ))}
          </div>
        </section>

        <section id="features" className="home-wrap home-section">
          <h2>Made for real exam answers</h2>
          <div className="home-features">
            {FEATURES.map(([title, body]) => <div key={title}><h3>{title}</h3><p>{body}</p></div>)}
          </div>
        </section>

        <section className="home-wrap home-section"><button className="home-button home-button-main" onClick={signUp}>Create a student account</button></section>
      </main>

      <footer className="home-footer">
        <div className="home-wrap">
          <p>© {new Date().getFullYear()} Examly. Examly is independent and has no affiliation with examination boards. Generated questions and AI feedback are for practice and do not constitute official papers or grades.</p>
          <nav aria-label="Footer">
            <button type="button" onClick={() => navigate("/privacy")}>Privacy</button>
            <button type="button" onClick={() => navigate("/terms")}>Terms</button>
            <a href="mailto:hello@examly.app">Contact</a>
          </nav>
        </div>
      </footer>
    </div>
  );
};

export default LandingPage;
