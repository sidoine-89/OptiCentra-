"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import jsPDF from "jspdf";
import LoanCard from "../components/LoanCard";

type ParsedLoan = {
  id: number;
  lenderName: string;
  fileName: string;
  loanAmount: string;
  interestRate: string;
  monthlyPayment: string;
  apr: string;
  cashToClose: string;
};

type Lead = {
  fullName: string;
  email: string;
  phone: string;
  goal: string;
  selectedLoanGoal: string | null;
  recommendedLender: string;
  strategy: string;
  horizonYears: number;
  plansToRefi: boolean;
  refiYears: number;
  timestamp: string;
};

type LeadFormGoal =
  | "lower_monthly"
  | "lower_closing"
  | "better_longterm"
  | "not_sure";

type LeadForm = {
  fullName: string;
  email: string;
  phone: string;
  goal: LeadFormGoal;
};

const INITIAL_LEAD_FORM: LeadForm = {
  fullName: "",
  email: "",
  phone: "",
  goal: "lower_monthly",
};

function parseMoney(value: string | number | undefined | null): number {
  if (value === undefined || value === null) return 0;

  const cleaned = String(value).replace(/[^0-9.-]+/g, "");
  const parsed = Number(cleaned);

  return Number.isFinite(parsed) ? parsed : 0;
}

function formatMoney(value: number | undefined | null) {
  const safeValue = typeof value === "number" && Number.isFinite(value) ? value : 0;
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(safeValue);
}

function lenderLabel(index: number) {
  return `Lender ${String.fromCharCode(65 + index)}`;
}

function totalCost(loan: ParsedLoan, years: number = 5) {
  const months = years * 12;
  return parseMoney(loan.cashToClose) + parseMoney(loan.monthlyPayment) * months;
}

function refinanceAdjustedCost(loan: ParsedLoan, years: number) {
  const months = years * 12;
  return parseMoney(loan.cashToClose) + parseMoney(loan.monthlyPayment) * months;
}

function deltaSeverity(diff: number, base: number): "red" | "amber" {
  if (base <= 0) return "red";
  return diff / base > 0.15 ? "red" : "amber";
}

type RestoredSession = {
  editableLoans?: ParsedLoan[];
  confirmedLoans?: number[];
  strategy?: "longterm" | "monthly" | "cash";
  horizonYears?: number;
  refiYears?: number;
  plansToRefi?: boolean;
  selectedLoanGoal?: LoanGoal | null;
};

function parseSavedSession(): RestoredSession | null {
  if (typeof window === "undefined") return null;
  try {
    const saved = localStorage.getItem("opticentra_session");
    if (!saved) return null;
    return JSON.parse(saved) as RestoredSession;
  } catch (err) {
    console.error("Failed to load session:", err);
    return null;
  }
}

type LoanGoal = "purchase" | "rate_term" | "cash_out";

const GOAL_OPTIONS: Array<{
  id: LoanGoal;
  title: string;
  description: string;
}> = [
  {
    id: "purchase",
    title: "I'm buying a home",
    description:
      "Compare lender offers before you choose — avoid overpaying on one of the biggest purchases of your life.",
  },
  {
    id: "rate_term",
    title: "Lower my payment or rate",
    description:
      "See if refinancing could reduce your monthly payment, lower your rate, or improve your loan term.",
  },
  {
    id: "cash_out",
    title: "Get equity or cash out",
    description:
      "Explore how much equity you may be able to access while understanding the true cost of the refinance.",
  },
];

function goalShortLabel(goal: LoanGoal | null): string {
  switch (goal) {
    case "purchase":
      return "Buying a home";
    case "rate_term":
      return "Lower payment or rate";
    case "cash_out":
      return "Cash out / equity access";
    default:
      return "";
  }
}

export default function Home() {
  const [step, setStep] = useState(1);
  const [fileNames, setFileNames] = useState<string[]>([]);
  const [loans, setLoans] = useState<ParsedLoan[]>([]);
  const [editableLoans, setEditableLoans] = useState<ParsedLoan[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [strategy, setStrategy] = useState<"longterm" | "monthly" | "cash">("longterm");
  const [showMarketplace, setShowMarketplace] = useState(false);
  const [horizonYears, setHorizonYears] = useState(5);
  const [refiYears, setRefiYears] = useState(3);
  const [plansToRefi, setPlansToRefi] = useState(false);
  const [confirmedLoans, setConfirmedLoans] = useState<number[]>([]);
  const [leadForm, setLeadForm] = useState<LeadForm>(INITIAL_LEAD_FORM);
  const [leadSubmitted, setLeadSubmitted] = useState(false);
  const [showLeadsPanel, setShowLeadsPanel] = useState(false);
  const [leads, setLeads] = useState<Lead[]>([]);
  const [selectedLoanGoal, setSelectedLoanGoal] = useState<LoanGoal | null>(
    null
  );
  const [showDocEducation, setShowDocEducation] = useState(false);
  const selectedFilesRef = useRef<File[]>([]);
  const uploadSectionRef = useRef<HTMLDivElement>(null);
  const docEducationRef = useRef<HTMLDivElement>(null);
  const [hasHydrated, setHasHydrated] = useState(false);

  // LOAD (runs ONCE on page load).
  // Hydrating persisted state from localStorage requires effect-scoped setStates:
  // localStorage does not exist during SSR, so a lazy useState initializer would
  // create a hydration mismatch. React 18+ batches these setStates into a single
  // render, so the rule's "cascading renders" concern does not apply here.
  useEffect(() => {
    const restored = parseSavedSession();
    if (restored) {
      /* eslint-disable react-hooks/set-state-in-effect */
      setEditableLoans(restored.editableLoans || []);
      setConfirmedLoans(restored.confirmedLoans || []);
      setStrategy(restored.strategy || "longterm");
      setHorizonYears(restored.horizonYears || 5);
      setRefiYears(restored.refiYears || 3);
      setPlansToRefi(restored.plansToRefi || false);
      setSelectedLoanGoal(restored.selectedLoanGoal ?? null);
      if (restored.selectedLoanGoal) {
        setStep(3);
      }
      /* eslint-enable react-hooks/set-state-in-effect */
    }
    setHasHydrated(true);
  }, []);

  // SAVE (auto-sync on change)
  useEffect(() => {
    if (!hasHydrated) return;

    const data = {
      editableLoans,
      confirmedLoans,
      strategy,
      horizonYears,
      refiYears,
      plansToRefi,
      selectedLoanGoal,
    };

    try {
      localStorage.setItem("opticentra_session", JSON.stringify(data));
    } catch (err) {
      console.error("Failed to save session:", err);
    }
  }, [
    hasHydrated,
    editableLoans,
    confirmedLoans,
    strategy,
    horizonYears,
    refiYears,
    plansToRefi,
    selectedLoanGoal,
  ]);

  const toggleConfirmLoan = (loanId: number) => {
    setConfirmedLoans((current) =>
      current.includes(loanId)
        ? current.filter((id) => id !== loanId)
        : [...current, loanId]
    );
  };
  const allLoansConfirmed =
    loans.length > 0 && confirmedLoans.length === loans.length;

  const bestLoanIndex = useMemo(() => {
    if (loans.length === 0) return -1;

    let bestIndex = 0;
    let bestValue = Number.MAX_SAFE_INTEGER;

    loans.forEach((loan, index) => {
      let value: number = Number.MAX_SAFE_INTEGER;
      if (strategy === "monthly") {
        value = parseMoney(loan.monthlyPayment);
      } else if (strategy === "cash") {
        value = parseMoney(loan.cashToClose);
      } else if (strategy === "longterm") {
        const yearsToUse = plansToRefi ? refiYears : horizonYears;
        if (
          refinanceAdjustedCost(loan, yearsToUse) <
          refinanceAdjustedCost(loans[bestIndex], yearsToUse)
        ) {
          bestIndex = index;
        }
      } else {
        value = totalCost(loan, horizonYears);
      }
      if (value < bestValue) {
        bestValue = value;
        bestIndex = index;
      }
    });

    return bestIndex;
  }, [loans, strategy, horizonYears, refiYears, plansToRefi]);

  const bestLoan = bestLoanIndex >= 0 ? loans[bestLoanIndex] : null;

  const bestFiveYearCost = bestLoan ? totalCost(bestLoan, horizonYears) : 0;

  const years = plansToRefi ? refiYears : horizonYears;
  const months = years * 12;

  const fiveYearSavings =
    bestLoanIndex !== -1 && loans.length > 1
      ? Math.max(
          ...loans.map((loan) => parseMoney(loan.monthlyPayment) * months)
        ) -
        parseMoney(loans[bestLoanIndex].monthlyPayment) * months
      : 0;

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;

    const incoming = Array.from(files);
    const slots = Math.max(0, 3 - selectedFilesRef.current.length);
    const updatedFiles = [
      ...selectedFilesRef.current,
      ...incoming.slice(0, slots),
    ].slice(0, 3);
    selectedFilesRef.current = updatedFiles;

    if (slots === 0) return;

    setFileNames(updatedFiles.map((file) => file.name));
    setConfirmedLoans([]);
    setLoans([]);

    try {
      const parsedLoans = await Promise.all(
        updatedFiles.map(async (file, index) => {
          const formData = new FormData();
          formData.append("file", file);

          const res = await fetch("/api/analyze", {
            method: "POST",
            body: formData,
          });

          const data = await res.json();

          if (!res.ok) {
            throw new Error(data.error || "Failed");
          }

          const lines = data.extractedText.split("\n");

          const getValue = (label: string) => {
            const line = lines.find((l: string) =>
              l.startsWith(`${label}:`)
            );
            return line
              ? line.replace(`${label}:`, "").trim()
              : "Not found";
          };

          return {
            id: index + 1,
            lenderName: lenderLabel(index),
            fileName: file.name,
            loanAmount: getValue("Loan Amount"),
            interestRate: getValue("Interest Rate"),
            monthlyPayment: getValue("Monthly Payment"),
            apr: getValue("APR"),
            cashToClose: getValue("Cash to Close"),
          };
        })
      );

      setLoans(parsedLoans);
      setEditableLoans(parsedLoans);
    } catch (err) {
      console.error(err);
    }
  };

  const handleExport = () => {
    if (!loans.length || bestLoanIndex < 0) return;

    const doc = new jsPDF();

    const best = loans[bestLoanIndex];

    doc.setFontSize(16);
    doc.text("OptiCentra Loan Comparison", 20, 20);

    doc.setFontSize(12);
    doc.text(`Best Option: ${best.lenderName}`, 20, 35);
    doc.text(`Strategy: ${strategy}`, 20, 45);

    let y = 60;

    loans.forEach((loan) => {
      doc.text(`${loan.lenderName}`, 20, y);
      doc.text(`APR: ${loan.apr}`, 30, y + 8);
      doc.text(`Monthly: ${loan.monthlyPayment}`, 30, y + 16);
      doc.text(`Cash to Close: ${loan.cashToClose}`, 30, y + 24);
      doc.text(`${horizonYears}-Year Cost: ${formatMoney(totalCost(loan, horizonYears))}`, 30, y + 32);

      y += 45;
    });

    doc.save("opticentra-comparison.pdf");
  };

  const resetSession = () => {
    localStorage.removeItem("opticentra_session");
    window.location.reload();
  };

  const handleLeadSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!bestLoan) return;

    const lead = {
      fullName: leadForm.fullName,
      email: leadForm.email,
      phone: leadForm.phone,
      goal: leadForm.goal,
      selectedLoanGoal,
      recommendedLender: bestLoan.lenderName,
      strategy,
      horizonYears,
      plansToRefi,
      refiYears,
      timestamp: new Date().toISOString(),
    };

    try {
      const existing = JSON.parse(
        localStorage.getItem("opticentra_leads") || "[]"
      );
      existing.push(lead);
      localStorage.setItem("opticentra_leads", JSON.stringify(existing));
      setLeadSubmitted(true);
    } catch (err) {
      console.error("Failed to save lead:", err);
    }
  };

  const openLeadsPanel = () => {
    try {
      const raw = localStorage.getItem("opticentra_leads") || "[]";
      setLeads(JSON.parse(raw));
    } catch (err) {
      console.error("Failed to load leads:", err);
      setLeads([]);
    }
    setShowLeadsPanel(true);
  };

  const clearLeads = () => {
    localStorage.removeItem("opticentra_leads");
    setLeads([]);
  };

  const validateLoan = (loan: ParsedLoan) => {
    const warnings: string[] = [];

    const loanAmount = parseMoney(loan.loanAmount);
    const monthlyPayment = parseMoney(loan.monthlyPayment);
    const apr = parseMoney(loan.apr);
    const cashToClose = parseMoney(loan.cashToClose);
    const interestRate = parseMoney(loan.interestRate);

    if (!loan.lenderName || loan.lenderName === "Unknown Lender") {
      warnings.push("Lender name may be missing.");
    }

    if (loanAmount <= 0) warnings.push("Loan amount is missing or invalid.");
    if (monthlyPayment <= 0) warnings.push("Monthly payment is missing or invalid.");
    if (apr <= 0 || apr > 20) warnings.push("APR looks missing or unusually high.");
    if (interestRate <= 0 || interestRate > 20) warnings.push("Interest rate looks missing or unusually high.");
    if (cashToClose < 0) warnings.push("Cash to close is invalid.");

    return {
      warnings,
      confidence:
        warnings.length === 0 ? "High" : warnings.length <= 2 ? "Medium" : "Low",
    };
  };

  const getRecommendationExplanation = (
    bestLoan: ParsedLoan,
    comparedLoans: ParsedLoan[],
    goal: LoanGoal | null
  ): string => {
    if (!bestLoan || comparedLoans.length < 2) return "";

    const horizonCalc = plansToRefi ? refiYears : horizonYears;
    const bestMonthly = parseMoney(bestLoan.monthlyPayment);
    const bestCash = parseMoney(bestLoan.cashToClose);

    const others = comparedLoans.filter(
      (l) => l.lenderName !== bestLoan.lenderName
    );

    const monthlySavingsVsWorst =
      others.length > 0
        ? Math.max(...others.map((l) => parseMoney(l.monthlyPayment))) -
          bestMonthly
        : 0;

    const minMonthly = Math.min(
      ...comparedLoans.map((l) => parseMoney(l.monthlyPayment))
    );
    const minCash = Math.min(
      ...comparedLoans.map((l) => parseMoney(l.cashToClose))
    );

    const lowestMonthlyLender = comparedLoans.find(
      (l) => parseMoney(l.monthlyPayment) === minMonthly
    )?.lenderName;
    const lowestCashLender = comparedLoans.find(
      (l) => parseMoney(l.cashToClose) === minCash
    )?.lenderName;

    const isBestMonthly = bestMonthly === minMonthly;
    const isBestCash = bestCash === minCash;

    const cashTradeoff = bestCash - minCash;

    if (goal === "rate_term") {
      const primary = isBestMonthly
        ? `Based on your goal to lower your monthly payment, ${bestLoan.lenderName} appears stronger because it reduces your estimated monthly cost by up to ${formatMoney(monthlySavingsVsWorst)} versus the highest option.`
        : `${bestLoan.lenderName} fits your refinance goal by balancing monthly payment, APR, and upfront cost over your ${horizonCalc}-year horizon.`;
      const tradeoff =
        !isBestCash && lowestCashLender
          ? ` Tradeoff: ${lowestCashLender} requires ${formatMoney(cashTradeoff)} less cash to close.`
          : "";
      return primary + tradeoff;
    }

    if (goal === "cash_out") {
      const primary = `Based on your goal to access equity, ${bestLoan.lenderName} balances your cash needs against the long-term cost of the refinance over your ${horizonCalc}-year horizon.`;
      const tradeoff =
        !isBestMonthly && lowestMonthlyLender
          ? ` Tradeoff: ${lowestMonthlyLender} offers a lower monthly payment, but the structure may differ on rate or upfront cost.`
          : "";
      return primary + tradeoff;
    }

    if (goal === "purchase") {
      const primary = `Based on your goal of buying a home, ${bestLoan.lenderName} offers a strong combination of monthly affordability, upfront cost, and long-term value over your ${horizonCalc}-year horizon.`;
      const tradeoff =
        !isBestCash && lowestCashLender
          ? ` Tradeoff: ${lowestCashLender} requires ${formatMoney(cashTradeoff)} less cash upfront, which may matter if liquidity is tight.`
          : "";
      return primary + tradeoff;
    }

    return `${bestLoan.lenderName} offers the strongest overall match for your selected ${horizonCalc}-year scenario, balancing monthly payment, upfront cost, and APR.`;
  };

  const decisionCard = (
    <div className="relative rounded-2xl border border-emerald-500/30 bg-gradient-to-br from-emerald-500/10 to-transparent p-6 shadow-lg shadow-emerald-500/10">
      <div className="flex items-center justify-between">
        <p className="text-xs uppercase tracking-wide text-emerald-300">
          OptiCentra Recommendation
        </p>

        {bestLoan && allLoansConfirmed && (
          <span className="text-xs px-2 py-1 rounded-full bg-emerald-500/20 text-emerald-300">
            Best Option
          </span>
        )}
      </div>

      <h2 className="mt-3 text-2xl font-semibold tracking-tight text-white">
        {bestLoan && allLoansConfirmed
          ? bestLoan.lenderName
          : "Review loans to unlock recommendation"}
      </h2>

      <p className="mt-2 text-sm text-slate-300">
        {bestLoan && allLoansConfirmed
          ? getRecommendationExplanation(bestLoan, editableLoans, selectedLoanGoal)
          : "Confirm all loan estimates to unlock your AI-powered recommendation."}
      </p>

      {bestLoan && allLoansConfirmed && (
        <>
          {fiveYearSavings > 0 && (
            <p className="mt-4 text-lg font-semibold text-emerald-400">
              You could save up to {formatMoney(fiveYearSavings)}
            </p>
          )}

          <button
            onClick={() => setShowMarketplace(true)}
            className="mt-5 rounded-xl bg-gradient-to-r from-purple-500 to-emerald-500 px-5 py-3 text-sm font-semibold text-white shadow-md shadow-emerald-500/20 hover:from-purple-400 hover:to-emerald-400"
          >
            See If You Can Save More
          </button>

          {fiveYearSavings > 0 && (
            <p className="text-xs text-slate-400 mt-1">
              over your {plansToRefi ? refiYears : horizonYears}-year horizon
            </p>
          )}

          <p className="text-xs text-cyan-400 mt-2">
            AI-analyzed across multiple financial scenarios
          </p>
        </>
      )}
    </div>
  );

  const heroBlock = (
    <div className="relative overflow-hidden rounded-[2rem] border border-white/10 bg-[#0B1220] px-6 py-8 md:px-10 md:py-12">
      <div className="absolute right-0 top-0 h-72 w-72 rounded-full bg-cyan-500/10 blur-3xl" />
      <div className="absolute bottom-0 left-1/3 h-72 w-72 rounded-full bg-emerald-500/10 blur-3xl" />

      <div className="relative grid gap-8 md:grid-cols-[1.15fr_0.85fr] md:items-center">
        <div>
          <div className="mb-5 inline-flex items-center rounded-full border border-cyan-400/20 bg-cyan-400/10 px-3 py-1 text-xs font-medium text-cyan-300">
            AI mortgage decision engine
          </div>

          <h1 className="max-w-3xl text-3xl font-medium leading-snug tracking-tight text-white md:text-4xl">
            Know which mortgage offer is really better
            <span className="block text-slate-400">before you commit.</span>
          </h1>

          <p className="mt-5 max-w-2xl text-base leading-7 text-slate-400">
            Upload your Loan Estimates or quotes. OptiCentra compares monthly payment,
            cash to close, APR, and projected cost so you can make a confident decision.
          </p>

          <div className="mt-7 flex flex-col gap-3 sm:flex-row">
            <button
              type="button"
              onClick={() =>
                uploadSectionRef.current?.scrollIntoView({
                  behavior: "smooth",
                  block: "start",
                })
              }
              className="rounded-full bg-emerald-400 px-6 py-3 text-sm font-medium text-slate-950 transition hover:bg-emerald-300"
            >
              Start comparison
            </button>
            <button
              type="button"
              onClick={() => {
                setShowDocEducation(true);
                requestAnimationFrame(() => {
                  docEducationRef.current?.scrollIntoView({
                    behavior: "smooth",
                    block: "start",
                  });
                });
              }}
              className="rounded-full border border-white/10 px-6 py-3 text-sm font-medium text-slate-300 transition hover:bg-white/5"
            >
              What can I upload?
            </button>
          </div>

          <p className="mt-5 text-xs text-slate-500">
            AI-powered analysis. No lender bias. Your numbers, clearly explained.
          </p>
        </div>

        <div className="rounded-3xl border border-white/10 bg-white/[0.03] p-5 shadow-2xl shadow-black/30">
          <div className="mb-4 flex items-center justify-between">
            <p className="text-sm font-medium text-white">What OptiCentra compares</p>
            <span className="rounded-full bg-emerald-400/10 px-2 py-1 text-xs text-emerald-300">
              Unbiased
            </span>
          </div>

          <div className="space-y-3">
            {[
              {
                icon: "💳",
                title: "Monthly payment",
                desc: "Affordability impact",
              },
              {
                icon: "💰",
                title: "Cash to close",
                desc: "Upfront cost pressure",
              },
              {
                icon: "📊",
                title: "APR & rate",
                desc: "Pricing clarity",
              },
              {
                icon: "📈",
                title: "Projected cost",
                desc: "True long-term picture",
              },
            ].map((item) => (
              <div
                key={item.title}
                className="flex items-start gap-3 rounded-2xl border border-white/10 bg-slate-950/50 p-4"
              >
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-white/5 text-sm">
                  {item.icon}
                </div>

                <div>
                  <p className="text-sm font-medium text-slate-100">{item.title}</p>
                  <p className="mt-1 text-xs text-slate-500">{item.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="relative mt-8 grid grid-cols-2 gap-3 md:mt-10 md:grid-cols-4 md:gap-4">
        {[
          {
            icon: "🔒",
            title: "Your data is private",
            desc: "Secure, encrypted, never sold",
          },
          {
            icon: "⚖️",
            title: "Unbiased comparisons",
            desc: "We don’t play favorites",
          },
          {
            icon: "🤖",
            title: "AI-powered insights",
            desc: "Beyond APR analysis",
          },
          {
            icon: "🧠",
            title: "Decisions you can trust",
            desc: "Clear and transparent",
          },
        ].map((item) => (
          <div
            key={item.title}
            className="flex items-start gap-2 rounded-xl border border-white/10 bg-white/[0.02] p-3 md:gap-3 md:p-4"
          >
            <div className="text-base md:text-lg">{item.icon}</div>

            <div>
              <p className="text-xs font-medium text-white">{item.title}</p>
              <p className="text-[11px] leading-snug text-slate-500">{item.desc}</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );

  if (!hasHydrated) {
    return (
      <main className="min-h-screen bg-[#0B1220] text-white">
        <div className="mx-auto max-w-7xl px-4 py-8">
          <p className="text-slate-400">Loading OptiCentra...</p>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[#0B1220] px-4 py-6 text-white">

      {/* HEADER */}
      <header className="sticky top-0 z-50 -mx-4 mb-6 border-b border-slate-800 bg-[#0B1220]/90 px-4 py-4 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between">
          <div>
            <p className="text-lg font-semibold tracking-tight">OptiCentra</p>
            <p className="text-xs text-slate-500">AI Mortgage Intelligence</p>
          </div>

          <div className="flex gap-4">
            <label className="cursor-pointer rounded-xl bg-emerald-500 px-4 py-2 text-sm font-semibold text-black hover:bg-emerald-400">
              Add Loan
              <input
                type="file"
                multiple
                accept="application/pdf"
                className="hidden"
                onChange={(e) => handleFiles(e.target.files)}
              />
            </label>

            {loans.length > 0 && (
              <button
                onClick={handleExport}
                className="rounded-xl bg-white px-4 py-2 text-sm font-semibold text-black hover:bg-slate-200"
              >
                Download Comparison
              </button>
            )}

            <button
              onClick={() => {
                setStep(1);
                setLoans([]);
                setEditableLoans([]);
                selectedFilesRef.current = [];
                setFileNames([]);
                setConfirmedLoans([]);
                setLeadSubmitted(false);
                setLeadForm(INITIAL_LEAD_FORM);
                setShowMarketplace(false);
              }}
              className="rounded-xl border border-slate-700 px-4 py-2 text-sm text-slate-300 hover:bg-slate-800"
            >
              Restart
            </button>

            <button
              onClick={resetSession}
              className="rounded-xl border border-slate-700 px-4 py-2 text-sm text-slate-300 hover:bg-slate-800"
            >
              Reset Session
            </button>
          </div>
        </div>
      </header>

      {step === 1 && (
        <div className="flex min-h-[70vh] flex-col items-center justify-center px-4 text-center">
          <p className="text-xs uppercase tracking-wide text-emerald-400">
            Welcome to OptiCentra
          </p>
          <h1 className="mt-4 text-3xl md:text-4xl font-semibold tracking-tight text-white leading-relaxed">
            What are you trying to do today?
          </h1>
          <p className="mt-3 max-w-md text-slate-400 leading-relaxed">
            Choose your situation so we can guide your comparison.
          </p>

          <div className="mt-10 grid w-full max-w-4xl gap-4 md:grid-cols-3">
            {GOAL_OPTIONS.map((option) => (
              <button
                key={option.id}
                onClick={() => {
                  setSelectedLoanGoal(option.id);
                  setStep(2);
                }}
                className="rounded-2xl border border-slate-800 bg-[#111827] p-6 text-left transition hover:border-emerald-500/50 hover:bg-emerald-500/5 hover:shadow-md hover:shadow-emerald-500/10"
              >
                <p className="text-base font-semibold text-white">
                  {option.title}
                </p>
                <p className="mt-3 text-sm text-slate-400 leading-relaxed">
                  {option.description}
                </p>
              </button>
            ))}
          </div>
        </div>
      )}

      {step === 2 && (
        <div className="flex min-h-[60vh] flex-col items-center justify-center px-4 text-center">
          {selectedLoanGoal && (
            <p className="text-xs uppercase tracking-wide text-emerald-400">
              {goalShortLabel(selectedLoanGoal)}
            </p>
          )}
          <h1 className="mt-4 text-3xl md:text-4xl font-semibold tracking-tight text-white leading-relaxed">
            Great &mdash; let&rsquo;s compare your options
          </h1>
          <p className="mt-4 max-w-md text-slate-400 leading-relaxed">
            Upload your Loan Estimate or Loan Quote so OptiCentra can compare
            your options.
          </p>

          <button
            onClick={() => setStep(3)}
            className="mt-10 rounded-xl bg-gradient-to-r from-purple-500 to-emerald-500 px-8 py-3 text-sm font-semibold text-white shadow-md shadow-emerald-500/20 hover:from-purple-400 hover:to-emerald-400"
          >
            Continue to Upload
          </button>
        </div>
      )}

      {step === 3 && (
      <section className="mx-auto max-w-7xl space-y-8">

        {/* DECISION + HERO (order depends on whether the recommendation is unlocked) */}
        {bestLoan && allLoansConfirmed ? (
          <>
            {decisionCard}
            {heroBlock}
          </>
        ) : (
          <>
            {heroBlock}
            {decisionCard}
          </>
        )}
        {/* DOC EDUCATION (collapsible) */}
        <div ref={docEducationRef} className="rounded-2xl border border-slate-800 bg-[#111827] p-6">
          <button
            type="button"
            onClick={() => setShowDocEducation((v) => !v)}
            className="flex w-full items-center justify-between text-left"
            aria-expanded={showDocEducation}
          >
            <div>
              <p className="text-xs uppercase tracking-wide text-cyan-400">
                Not sure what to upload?
              </p>
              <p className="mt-1 text-base font-semibold text-white">
                Loan Estimate vs. Loan Quote
              </p>
            </div>
            <span className="ml-4 text-xl text-slate-400 transition">
              {showDocEducation ? "−" : "+"}
            </span>
          </button>

          {showDocEducation && (
            <div className="mt-6 grid gap-4 md:grid-cols-2">
              <div className="rounded-xl border border-slate-800 bg-[#0B1220] p-5">
                <p className="text-sm font-semibold text-white">
                  Loan Estimate
                </p>
                <p className="mt-2 text-xs text-slate-400 leading-relaxed">
                  A standardized 3-page document required by federal law
                  (TRID/RESPA). Lenders provide it within 3 business days of
                  your application. Because the format is the same everywhere,
                  it&rsquo;s the easiest document to compare across lenders.
                </p>
                <p className="mt-4 text-xs uppercase tracking-wide text-slate-500">
                  Usually contains
                </p>
                <ul className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-xs text-slate-400">
                  <li>• Loan amount</li>
                  <li>• Interest rate</li>
                  <li>• APR</li>
                  <li>• Monthly payment</li>
                  <li>• Closing costs</li>
                  <li>• Cash to close</li>
                  <li>• Total interest</li>
                  <li>• 5-year cost projection</li>
                </ul>
              </div>

              <div className="rounded-xl border border-slate-800 bg-[#0B1220] p-5">
                <p className="text-sm font-semibold text-white">Loan Quote</p>
                <p className="mt-2 text-xs text-slate-400 leading-relaxed">
                  An informal estimate, often generated before a full
                  application. It uses early inputs like your credit score
                  range, purchase price, loan amount, and property value.
                  It&rsquo;s useful for ballpark numbers, but figures may
                  shift after full underwriting.
                </p>
              </div>
            </div>
          )}
        </div>

       <div ref={uploadSectionRef} className="rounded-2xl border border-slate-800 bg-[#111827] p-6 text-center">

      <p className="text-base font-semibold text-white">
        Upload a Loan Estimate or Loan Quote
      </p>
      <p className="mt-2 text-sm text-slate-400 leading-relaxed">
        OptiCentra will extract the key numbers and compare your options side by side.
      </p>

      <label
        className={`mt-5 block cursor-pointer rounded-xl border border-dashed p-8 transition
          ${isDragging ? "border-emerald-400 bg-emerald-500/10" : "border-slate-600 hover:border-emerald-400"}
        `}
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          handleFiles(e.dataTransfer.files);
        }}
      >

        <p className="text-slate-300 font-medium text-lg">
          {isDragging ? "Drop your files here" : "Click or drag files here"}
        </p>

        <p className="text-xs text-slate-500 mt-2">
          PDF only • Max 3 files
        </p>

        <input
          type="file"
          multiple
          accept="application/pdf"
          className="hidden"
          onChange={(e) => handleFiles(e.target.files)}
        />

      </label>

    </div>

    <div className="rounded-2xl border border-slate-800 bg-[#111827] p-5">
      <div className="flex items-center justify-between">
        <p className="text-sm text-slate-400">Time Horizon</p>
        <p className="text-sm font-bold text-emerald-400">
          {horizonYears} years
        </p>
      </div>

      <input
        type="range"
        min={1}
        max={10}
        value={horizonYears}
        onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
          setHorizonYears(Number(e.currentTarget.value || 5));
        }}
        className="mt-4 w-full accent-emerald-500"
      />

      <p className="mt-2 text-xs text-slate-500">
        Adjust how long you plan to keep the loan
      </p>
    </div>

    <div className="rounded-2xl border border-slate-800 bg-[#111827] p-5">
      <div className="flex items-center justify-between gap-4">
        <div>
          <p className="text-sm font-semibold text-white">
            Refinance Scenario
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Adjust recommendation if you may refinance soon.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setPlansToRefi(!plansToRefi)}
          className={`rounded-xl px-4 py-2 text-sm font-semibold ${
            plansToRefi
              ? "bg-emerald-500 text-black"
              : "border border-slate-700 text-slate-400"
          }`}
        >
          {plansToRefi ? "Refi On" : "Refi Off"}
        </button>
      </div>

      {plansToRefi && (
        <div className="mt-5">
          <div className="flex items-center justify-between">
            <p className="text-sm text-slate-400">Expected refinance timing</p>
            <p className="text-sm font-bold text-emerald-400">
              {refiYears} years
            </p>
          </div>

          <input
            type="range"
            min={1}
            max={7}
           value={refiYears}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
              setRefiYears(Number(e.currentTarget.value || 3))
            }
            className="mt-4 w-full accent-emerald-500"
          />

          <p className="mt-2 text-xs text-slate-500">
            Shorter refinance windows increase the importance of upfront cash to close.
          </p>
        </div>
      )}
    </div>

        {/* FILES */}
        {fileNames.length > 0 && (
          <div className="bg-[#111827] p-4 rounded-2xl border border-slate-800">
            {fileNames.map((f, i) => (
              <p key={i}>• {f}</p>
            ))}
          </div>
        )}

        {loans.length > 0 && !allLoansConfirmed && (
          <section className="rounded-3xl border border-amber-500/30 bg-amber-500/10 p-6">
            <p className="text-xs font-semibold uppercase tracking-wide text-amber-400">
              Recommendation Locked
            </p>

            <h3 className="mt-2 text-2xl font-semibold tracking-tight text-amber-200">
              Confirm extracted details to unlock recommendation
            </h3>

            <p className="mt-2 text-sm text-amber-100">
              Please review and confirm each uploaded loan estimate before OptiCentra
              provides a final recommendation.
            </p>
            <button
  onClick={() => setConfirmedLoans(loans.map((loan) => loan.id))}
  className="mt-5 rounded-xl bg-emerald-500 px-5 py-3 text-sm font-semibold text-black hover:bg-emerald-400"
>
  Confirm All Extracted Details
</button>
          </section>
        )}

        {/* KPI */}
        {bestLoan && (
          <div className="grid md:grid-cols-3 gap-4">
            <div className="p-4 bg-[#111827] rounded-2xl border border-slate-800">
              <p className="text-xs text-slate-400">{horizonYears}-Year Cost</p>
              <p className="text-xl font-bold mt-2">
                {formatMoney(bestFiveYearCost)}
              </p>
            </div>

            <div className="p-4 bg-[#111827] rounded-2xl border border-slate-800">
              <p className="text-xs text-slate-400">Savings</p>
              <p className="text-xl text-emerald-400 font-bold mt-2">
                {formatMoney(fiveYearSavings)}
              </p>
            </div>

            <div className="p-4 bg-[#111827] rounded-2xl border border-slate-800">
              <p className="text-xs text-slate-400">Loans</p>
              <p className="text-xl font-bold mt-2">
                {loans.length}
              </p>
            </div>
          </div>
        )}

        {showMarketplace && bestLoan && (
          <section className="rounded-3xl border border-slate-800 bg-[#111827] p-6">
            <p className="text-xs font-semibold uppercase tracking-wide text-emerald-400">
              Lender Match Request
            </p>

            {leadSubmitted ? (
              <>
                <h3 className="mt-2 text-2xl font-semibold tracking-tight">Request received.</h3>
                <p className="mt-2 max-w-2xl text-sm text-slate-300">
                  OptiCentra will use your loan comparison to identify
                  better-fit lender options.
                </p>
              </>
            ) : (
              <>
                <h3 className="mt-2 text-2xl font-semibold tracking-tight">
                  Tell us where to send better offers
                </h3>
                <p className="mt-2 max-w-2xl text-sm text-slate-400">
                  We&apos;ll match your {bestLoan.lenderName} estimate against
                  competing lenders and send results to your inbox.
                </p>

                <form onSubmit={handleLeadSubmit} className="mt-6 space-y-4">
                  <div className="grid gap-4 md:grid-cols-2">
                    <label className="block">
                      <span className="text-xs uppercase tracking-wide text-slate-400">
                        Full name
                      </span>
                      <input
                        required
                        type="text"
                        value={leadForm.fullName}
                        onChange={(e) =>
                          setLeadForm({ ...leadForm, fullName: e.target.value })
                        }
                        className="mt-1 w-full rounded-xl border border-slate-700 bg-[#0B1220] px-4 py-3 text-sm text-white outline-none focus:border-emerald-500"
                      />
                    </label>

                    <label className="block">
                      <span className="text-xs uppercase tracking-wide text-slate-400">
                        Email
                      </span>
                      <input
                        required
                        type="email"
                        value={leadForm.email}
                        onChange={(e) =>
                          setLeadForm({ ...leadForm, email: e.target.value })
                        }
                        className="mt-1 w-full rounded-xl border border-slate-700 bg-[#0B1220] px-4 py-3 text-sm text-white outline-none focus:border-emerald-500"
                      />
                    </label>

                    <label className="block">
                      <span className="text-xs uppercase tracking-wide text-slate-400">
                        Phone (optional)
                      </span>
                      <input
                        type="tel"
                        value={leadForm.phone}
                        onChange={(e) =>
                          setLeadForm({ ...leadForm, phone: e.target.value })
                        }
                        className="mt-1 w-full rounded-xl border border-slate-700 bg-[#0B1220] px-4 py-3 text-sm text-white outline-none focus:border-emerald-500"
                      />
                    </label>

                    <label className="block">
                      <span className="text-xs uppercase tracking-wide text-slate-400">
                        Goal
                      </span>
                      <select
                        value={leadForm.goal}
                        onChange={(e) =>
                          setLeadForm({
                            ...leadForm,
                            goal: e.target.value as LeadFormGoal,
                          })
                        }
                        className="mt-1 w-full rounded-xl border border-slate-700 bg-[#0B1220] px-4 py-3 text-sm text-white outline-none focus:border-emerald-500"
                      >
                        <option value="lower_monthly">
                          Lower monthly payment
                        </option>
                        <option value="lower_closing">Lower closing cost</option>
                        <option value="better_longterm">
                          Better long-term value
                        </option>
                        <option value="not_sure">Not sure</option>
                      </select>
                    </label>
                  </div>

                  <button
                    type="submit"
                    className="rounded-xl bg-emerald-500 px-6 py-3 text-sm font-semibold text-black hover:bg-emerald-400"
                  >
                    Submit Request
                  </button>
                </form>
              </>
            )}
          </section>
        )}

        {/* MOBILE CARDS */}
        <div className="grid gap-4 md:hidden">
        {loans.map((loan, index) => {
  const validation = validateLoan(loan);
  return (
  <div key={loan.id}>
    <LoanCard
      lenderName={loan.lenderName}
      apr={loan.apr}
      monthlyPayment={loan.monthlyPayment}
      isBest={index === bestLoanIndex}
      monthlyDelta={
        bestLoan
          ? parseMoney(loan.monthlyPayment) - parseMoney(bestLoan.monthlyPayment)
          : 0
      }
      aprDelta={
        bestLoan
          ? parseMoney(loan.apr) - parseMoney(bestLoan.apr)
          : 0
      }
    />

    {validation.warnings.length > 0 && (
      <div className="mt-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-200">
        <p className="font-semibold">
          Confidence: {validation.confidence}
        </p>

        <ul className="mt-2 list-disc pl-5">
          {validation.warnings.map((warning, index) => (
            <li key={index}>{warning}</li>
          ))}
        </ul>
      </div>
    )}

    <button
      onClick={() => toggleConfirmLoan(loan.id)}
      className={`mt-3 rounded-xl px-4 py-2 text-sm font-semibold ${
        confirmedLoans.includes(loan.id)
          ? "bg-emerald-500 text-black"
          : "bg-slate-700 text-white"
      }`}
    >
      {confirmedLoans.includes(loan.id) ? "Confirmed" : "Confirm Details"}
    </button>
  </div>
  );
})}
</div>

        {loans.length > 0 && (
          <section className="rounded-3xl border border-slate-800 bg-[#111827] p-6">
            <div className="mb-6">
              <p className="text-xs font-semibold uppercase tracking-wide text-emerald-400">
                Visual Insight
              </p>
              <h3 className="mt-2 text-2xl font-semibold tracking-tight">{horizonYears}-Year Cost Comparison</h3>
              <p className="mt-2 text-sm text-slate-400">
                Lower bars represent stronger long-term value.
              </p>
            </div>

            <div className="space-y-5">
              {loans.map((loan, index) => {
                const cost = totalCost(loan, horizonYears);
                const maxCost = Math.max(...loans.map((l) => totalCost(l, horizonYears)));
                const width = maxCost > 0 ? (cost / maxCost) * 100 : 0;
                const isBest = index === bestLoanIndex;

                return (
                  <div key={loan.id}>
                    <div className="mb-2 flex items-center justify-between text-sm">
                      <div>
                        <p className="font-semibold">{loan.lenderName}</p>
                        <p className="text-xs text-slate-500">{loan.fileName}</p>
                      </div>
                      <p className={isBest ? "font-bold text-emerald-400" : "text-slate-300"}>
                        {formatMoney(cost)}
                      </p>
                    </div>

                    <div className="h-4 overflow-hidden rounded-full bg-[#0B1220]">
                      <div
                        className={`h-full rounded-full ${
                          isBest ? "bg-emerald-500" : "bg-slate-600"
                        }`}
                        style={{ width: `${width}%` }}
                      />
                    </div>

                    {isBest && (
                      <p className="mt-2 text-xs font-semibold text-emerald-400">
                        Best {horizonYears}-year value
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* TABLE */}
        {loans.length > 0 && (
          <div className="hidden md:block overflow-hidden rounded-3xl border border-slate-800 bg-[#111827]">
            <table className="w-full text-sm">
              <thead className="bg-[#0B1220] text-slate-400">
                <tr>
                  <th className="p-3">Lender</th>
                  <th>Loan</th>
                  <th>Rate</th>
                  <th>APR</th>
                  <th>Monthly Payment</th>
                  <th>Cash</th>
                  <th>{horizonYears}Y</th>
                </tr>
              </thead>

              <tbody>
                {loans.map((loan, index) => {
                  const validation = validateLoan(loan);
                  const monthlyDiff = bestLoan
                    ? parseMoney(loan.monthlyPayment) -
                      parseMoney(bestLoan.monthlyPayment)
                    : 0;
                  const cashDiff = bestLoan
                    ? parseMoney(loan.cashToClose) -
                      parseMoney(bestLoan.cashToClose)
                    : 0;
                  const totalDiff = bestLoan
                    ? totalCost(loan, horizonYears) -
                      totalCost(bestLoan, horizonYears)
                    : 0;
                  const monthlySev = bestLoan
                    ? deltaSeverity(monthlyDiff, parseMoney(bestLoan.monthlyPayment))
                    : "red";
                  const cashSev = bestLoan
                    ? deltaSeverity(cashDiff, parseMoney(bestLoan.cashToClose))
                    : "red";
                  const totalSev = bestLoan
                    ? deltaSeverity(totalDiff, totalCost(bestLoan, horizonYears))
                    : "red";
                  return (
                  <tr
                    key={loan.id}
                    className={
                      index === bestLoanIndex
                        ? "bg-emerald-500/10 border-l-4 border-emerald-500"
                        : "border-l-4 border-transparent"
                    }
                  >
                    <td className="p-3">
                      {loan.lenderName}
                      {index === bestLoanIndex && (
                        <span className="ml-2 text-xs bg-emerald-500 px-2 py-1 rounded">
                          Best
                        </span>
                      )}
                      {validation.confidence !== "High" && (
                        <span
                          title={validation.warnings.join("\n")}
                          className={`ml-2 cursor-help rounded border px-2 py-1 text-xs ${
                            validation.confidence === "Medium"
                              ? "border-amber-500/40 bg-amber-500/20 text-amber-300"
                              : "border-red-500/40 bg-red-500/20 text-red-300"
                          }`}
                        >
                          ⚠ {validation.confidence}
                        </span>
                      )}
                    </td>
                    <td>{loan.loanAmount}</td>
                    <td>{loan.interestRate}</td>
                    <td className="px-4 py-4">
                      <p>{loan.apr}</p>
                      {index !== bestLoanIndex && bestLoan && (
                        <p className="mt-1 text-xs text-red-300">
                          ↑{" "}
                          {(
                            parseMoney(loan.apr) - parseMoney(bestLoan.apr)
                          ).toFixed(2)}
                          % higher
                        </p>
                      )}
                    </td>

                    <td className="px-4 py-3">
                      <p className="text-xl font-bold text-white">
                        ${parseMoney(loan.monthlyPayment).toLocaleString()}
                      </p>
                      {index === bestLoanIndex && (
                        <p className="mt-1 text-xs text-emerald-400">Best</p>
                      )}
                      {index !== bestLoanIndex && bestLoan && (
                        <p
                          className={`mt-1 text-xs ${
                            monthlySev === "red"
                              ? "text-red-300"
                              : "text-amber-300"
                          }`}
                        >
                          ↑ {formatMoney(monthlyDiff)}/mo
                        </p>
                      )}
                    </td>

                    <td className="px-4 py-4">
                      <p>{loan.cashToClose}</p>
                      {index === bestLoanIndex && (
                        <p className="mt-1 text-xs text-emerald-400">Best</p>
                      )}
                      {index !== bestLoanIndex && bestLoan && (
                        <p
                          className={`mt-1 text-xs ${
                            cashDiff < 0
                              ? "text-emerald-300"
                              : cashSev === "red"
                              ? "text-red-300"
                              : "text-amber-300"
                          }`}
                        >
                          {cashDiff < 0 ? "↓ " : "↑ "}
                          {formatMoney(Math.abs(cashDiff))}{" "}
                          {cashDiff < 0 ? "less upfront" : "more upfront"}
                        </p>
                      )}
                    </td>

                    <td className="px-4 py-4 font-bold">
                      <p>{formatMoney(totalCost(loan, horizonYears))}</p>
                      {index === bestLoanIndex && (
                        <p className="mt-1 text-xs text-emerald-400">Best</p>
                      )}
                      {index !== bestLoanIndex && bestLoan && (
                        <p
                          className={`mt-1 text-xs ${
                            totalSev === "red"
                              ? "text-red-300"
                              : "text-amber-300"
                          }`}
                        >
                          ↑ {formatMoney(totalDiff)} over {horizonYears} yrs
                        </p>
                      )}
                    </td>

                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

      </section>
      )}

      {process.env.NODE_ENV === "development" && (
        <>
          <button
            onClick={openLeadsPanel}
            className="fixed bottom-4 right-4 z-50 rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-2 text-xs text-slate-400 hover:bg-slate-700 hover:text-white"
          >
            View Leads
          </button>

          {showLeadsPanel && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
              <div className="max-h-[80vh] w-full max-w-2xl overflow-auto rounded-2xl border border-slate-700 bg-[#111827] p-5">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-semibold text-white">
                    Leads ({leads.length})
                  </p>
                  <div className="flex gap-2">
                    <button
                      onClick={clearLeads}
                      className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-1 text-xs text-red-300 hover:bg-red-500/20"
                    >
                      Clear Leads
                    </button>
                    <button
                      onClick={() => setShowLeadsPanel(false)}
                      className="rounded-lg border border-slate-700 px-3 py-1 text-xs text-slate-400 hover:text-white"
                    >
                      Close
                    </button>
                  </div>
                </div>

                {leads.length === 0 ? (
                  <p className="mt-4 text-sm text-slate-500">No leads yet.</p>
                ) : (
                  <ul className="mt-4 space-y-3">
                    {leads.map((lead, i) => (
                      <li
                        key={i}
                        className="rounded-xl border border-slate-800 bg-[#0B1220] p-3 text-xs"
                      >
                        <p className="font-semibold text-white">
                          {lead.fullName}{" "}
                          <span className="text-slate-500">
                            — {lead.email}
                          </span>
                        </p>
                        <p className="mt-1 text-slate-400">
                          Goal: {lead.goal} · Lender:{" "}
                          {lead.recommendedLender} · Strategy: {lead.strategy}
                        </p>
                        <p className="mt-1 text-slate-500">
                          {new Date(lead.timestamp).toLocaleString()}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}
        </>
      )}
    </main>
  );
}