/** The public home page. Styles: src/styles/home-page.css. */
import { useNavigate } from "react-router-dom";
import { Check, Menu, User } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { ExamExamples } from "@/components/landing/ExamExamples";
import "@/styles/home-page.css";

const SECTIONS: Array<[string, string]> = [
  ["Levels", "levels"],
  ["Features", "features"],
  ["For teachers", "teachers"],
  ["Pricing", "pricing"],
];

const LEVELS = [
  { name: "School", about: "Core subjects and short topic tests.", questions: [<>Solve 3(<i>x</i> − 2) = 15</>, "Why do seasons change?", "Describe the main character"] },
  { name: "College", about: "Longer questions, essays and data.", questions: [<>Differentiate <i>x</i>³ − 4<i>x</i></>, "Explain how a vaccine works", "Compare two sources"] },
  { name: "University", about: "Course topics, or a past paper.", questions: ["Find a confidence interval", "Prove that √2 is irrational", "Evaluate a monetary policy"] },
  { name: "Work and training", about: "Professional courses and certificates.", questions: ["Stop backflow in a pipe", "Isolate a machine safely", "Carry out a risk assessment"] },
];

const FEATURES = [
  ["Any starting point", "Type a topic, choose from a list or upload a paper as a PDF."],
  ["Proper answer tools", "A maths keyboard, graphs to draw, tables to fill and passages to read."],
  ["Marks for your working", "Correct steps still count when the final answer is wrong."],
  ["Timed or untimed", "Work against the clock, or take as long as you need."],
  ["Save and return", "Leave an exam half-finished and carry on later."],
  ["Know what is next", "Scores by topic show where to spend your time."],
];

/** Example prices while the real ones are being decided. */
const PLANS = [
  { name: "Free", about: "For trying Examly and light study.", price: "£0", period: "", items: ["Free credits when you join", "Every type of question", "Progress for each topic"], action: "Choose Free" },
  { name: "Student Pro", about: "For regular study and exam season.", price: "£7.99", period: "a month", items: ["A larger credit allowance", "Upload papers as PDFs", "Full feedback on every answer"], action: "Choose Pro", main: true },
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
              <DropdownMenuItem onSelect={signUp}>Create a teacher account</DropdownMenuItem>
              <DropdownMenuItem asChild><a href="mailto:hello@examly.app">Help and contact</a></DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      <main>
        <div className="home-wrap home-intro">
          <h1>Turn any topic into an exam</h1>
          <p>For school, university or a course at work. Examly writes the questions, marks your answers and explains every mark.</p>
        </div>

        <ExamExamples />

        <section id="levels" className="home-wrap home-section">
          <h2>Whatever you are studying for</h2>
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

        <section id="teachers" className="home-wrap home-section">
          <div className="home-teachers">
            <div>
              <h2>For teachers and trainers</h2>
              <p>Set one exam for a whole group. See results for each person, and the questions most of them missed.</p>
            </div>
            <button type="button" className="home-button" onClick={signUp}>Create a class</button>
          </div>
        </section>

        <section id="pricing" className="home-wrap home-section home-pricing">
          <div>
            <h2>Pricing</h2>
            <p>Every new account starts with free credits. Creating an exam or having it marked uses credits, and marking your own work is always free.</p>
            <p>Prices are not final yet.</p>
            <button type="button" className="home-text-link" onClick={() => navigate("/pricing")}>More about pricing</button>
          </div>
          <div className="home-plans">
            {PLANS.map(plan => (
              <div key={plan.name}>
                <h3>{plan.name}</h3>
                <p>{plan.about}</p>
                <p className="home-price"><b>{plan.price}</b> {plan.period}</p>
                <ul>{plan.items.map(item => <li key={item}><Check aria-hidden="true" />{item}</li>)}</ul>
                <button type="button" className={plan.main ? "home-button home-button-main" : "home-button"} onClick={signUp}>{plan.action}</button>
              </div>
            ))}
          </div>
        </section>
      </main>

      <footer className="home-footer">
        <div className="home-wrap">
          <p>© {new Date().getFullYear()} Examly. Independent practice software, not affiliated with any examination body.</p>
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
