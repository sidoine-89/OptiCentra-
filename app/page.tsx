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
  recommendedLender: string;
  strategy: string;
  horizonYears: number;
  plansToRefi: boolean;
  refiYears: number;
  timestamp: string;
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
  const [leadForm, setLeadForm] = useState({
    fullName: "",
    email: "",
    phone: "",
    goal: "lower_monthly" as
      | "lower_monthly"
      | "lower_closing"
      | "better_longterm"
      | "not_sure",
  });
  const [leadSubmitted, setLeadSubmitted] = useState(false);
  const [showLeadsPanel, setShowLeadsPanel] = useState(false);
  const [leads, setLeads] = useState<Lead[]>([]);
  const selectedFilesRef = useRef<File[]>([]);
  const hasHydrated = useRef(false);

  // LOAD (runs ONCE on page load)
  useEffect(() => {
    const saved = localStorage.getItem("opticentra_session");

    if (saved) {
      try {
        const parsed = JSON.parse(saved);

        setEditableLoans(parsed.editableLoans || []);
        setConfirmedLoans(parsed.confirmedLoans || []);
        setStrategy(parsed.strategy || "longterm");
        setHorizonYears(parsed.horizonYears || 5);
        setRefiYears(parsed.refiYears || 3);
        setPlansToRefi(parsed.plansToRefi || false);
      } catch (err) {
        console.error("Failed to load session:", err);
      }
    }

    hasHydrated.current = true;
  }, []);

  // SAVE (auto-sync on change)
  useEffect(() => {
    if (!hasHydrated.current) return;

    const data = {
      editableLoans,
      confirmedLoans,
      strategy,
      horizonYears,
      refiYears,
      plansToRefi,
    };

    try {
      localStorage.setItem("opticentra_session", JSON.stringify(data));
    } catch (err) {
      console.error("Failed to save session:", err);
    }
  }, [
    editableLoans,
    confirmedLoans,
    strategy,
    horizonYears,
    refiYears,
    plansToRefi,
  ]);

  const toggleConfirmLoan = (loanId: number) => {
    setConfirmedLoans((current) =>
      current.includes(loanId)
        ? current.filter((id) => id !== loanId)
        : [...current, loanId]
    );
  };
const allLoansConfirmed = loans.length > 0 && confirmedLoans.length === loans.length;
  useEffect(() => {
    const seen = localStorage.getItem("seenOnboarding");
    if (seen) setStep(3);
  }, []);

  useEffect(() => {
    if (step === 3) {
      localStorage.setItem("seenOnboarding", "true");
    }
  }, [step]);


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

  const worstFiveYearCost =
    loans.length > 0 ? Math.max(...loans.map((l) => totalCost(l, horizonYears))) : 0;

  const years = plansToRefi ? refiYears : horizonYears;
  const months = years * 12;

  const fiveYearSavings =
    bestLoanIndex !== -1 && loans.length > 1
      ? Math.max(
          ...loans.map((loan) => parseMoney(loan.monthlyPayment) * months)
        ) -
        parseMoney(loans[bestLoanIndex].monthlyPayment) * months
      : 0;

  const highestMonthly =
    loans.length > 0
      ? Math.max(...loans.map((l) => parseMoney(l.monthlyPayment)))
      : 0;

  const bestMonthly = bestLoan ? parseMoney(bestLoan.monthlyPayment) : 0;

  const monthlyDiff =
    highestMonthly > bestMonthly ? highestMonthly - bestMonthly : 0;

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
    comparedLoans: ParsedLoan[]
  ) => {
    if (!bestLoan || comparedLoans.length < 2) return "";

    const bestMonthly = parseMoney(bestLoan.monthlyPayment);
    const bestCash = parseMoney(bestLoan.cashToClose);
    const bestApr = parseMoney(bestLoan.apr);

    const highestMonthly = Math.max(
      ...comparedLoans.map((loan) => parseMoney(loan.monthlyPayment))
    );

    const highestCash = Math.max(
      ...comparedLoans.map((loan) => parseMoney(loan.cashToClose))
    );

    const monthlySavings = highestMonthly - bestMonthly;
    const cashSavings = highestCash - bestCash;

    if (strategy === "monthly") {
      return `${bestLoan.lenderName} is recommended because it provides the lowest monthly payment, saving up to $${monthlySavings.toLocaleString()} per month compared with the highest monthly option.`;
    }

    if (strategy === "cash") {
      return `${bestLoan.lenderName} is recommended because it requires the lowest upfront cash to close, saving up to $${cashSavings.toLocaleString()} at closing compared with the highest cash-to-close option.`;
    }

    return `${bestLoan.lenderName} is recommended because it offers the strongest long-term value across your selected ${plansToRefi ? refiYears : horizonYears}-year scenario, balancing monthly payment, upfront cost, and APR.`;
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

      <h2 className="mt-3 text-2xl font-bold text-white">
        {bestLoan && allLoansConfirmed
          ? bestLoan.lenderName
          : "Review loans to unlock recommendation"}
      </h2>

      <p className="mt-2 text-sm text-slate-300">
        {bestLoan && allLoansConfirmed
          ? getRecommendationExplanation(bestLoan, editableLoans)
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
            className="mt-5 rounded-xl bg-gradient-to-r from-purple-500 to-emerald-500 px-5 py-3 text-sm font-bold text-white shadow-md shadow-emerald-500/20 hover:from-purple-400 hover:to-emerald-400"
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
    <div className="rounded-3xl border border-slate-800 bg-[#111827] p-6">
      <h1 className="text-3xl font-bold text-white text-center">
        Upload your loan estimate.
        <br />
        <span className="bg-gradient-to-r from-blue-400 to-cyan-400 bg-clip-text text-transparent">
          We&rsquo;ll tell you if you&rsquo;re overpaying.
        </span>
      </h1>

      <p className="text-center text-slate-400 mt-3">
        Compare multiple lenders instantly using AI &mdash; beyond APR.
      </p>
    </div>
  );

  return (
    <main className="min-h-screen bg-[#0B1220] px-4 py-6 text-white">

      {/* HEADER */}
      <header className="sticky top-0 z-50 -mx-4 mb-6 border-b border-slate-800 bg-[#0B1220]/90 px-4 py-4 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between">
          <div>
            <p className="text-lg font-bold">OptiCentra</p>
            <p className="text-xs text-slate-500">AI Mortgage Intelligence</p>
          </div>

          <div className="flex gap-4">
            <label className="cursor-pointer rounded-xl bg-emerald-500 px-4 py-2 text-sm font-bold text-black hover:bg-emerald-400">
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
                localStorage.removeItem("seenOnboarding");
                setStep(1);
                setLoans([]);
                setEditableLoans([]);
                selectedFilesRef.current = [];
                setFileNames([]);
                setConfirmedLoans([]);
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
        <div className="flex min-h-[60vh] flex-col items-center justify-center text-center">
          <h1 className="text-3xl font-bold mb-4">Welcome to OptiCentra</h1>
          <p className="text-slate-400 max-w-md">
            Compare mortgage loan estimates instantly and find the best financial option.
          </p>

          <button
            onClick={() => setStep(2)}
            className="mt-6 rounded-xl bg-emerald-500 px-6 py-3 font-semibold text-black"
          >
            Get Started
          </button>
        </div>
      )}

      {step === 2 && (
        <div className="flex min-h-[60vh] flex-col items-center justify-center text-center">
          <h2 className="text-2xl font-bold mb-4">How it works</h2>

          <div className="space-y-3 text-slate-400">
            <p>1. Upload your loan estimates</p>
            <p>2. We analyze rates, APR, and costs</p>
            <p>3. Get the best recommendation instantly</p>
          </div>

          <button
            onClick={() => setStep(3)}
            className="mt-6 rounded-xl bg-emerald-500 px-6 py-3 font-semibold text-black"
          >
            Continue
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
       <div className="rounded-2xl border border-slate-800 bg-[#111827] p-6 text-center">

      <p className="text-sm text-slate-400 mb-3">
        Upload up to 3 loan estimates (PDF)
      </p>

      <label
        className={`block cursor-pointer rounded-xl border border-dashed p-8 transition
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
          className={`rounded-xl px-4 py-2 text-sm font-bold ${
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

            <h3 className="mt-2 text-2xl font-bold text-amber-200">
              Confirm extracted details to unlock recommendation
            </h3>

            <p className="mt-2 text-sm text-amber-100">
              Please review and confirm each uploaded loan estimate before OptiCentra
              provides a final recommendation.
            </p>
            <button
  onClick={() => setConfirmedLoans(loans.map((loan) => loan.id))}
  className="mt-5 rounded-xl bg-emerald-500 px-5 py-3 text-sm font-bold text-black hover:bg-emerald-400"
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
                <h3 className="mt-2 text-2xl font-bold">Request received.</h3>
                <p className="mt-2 max-w-2xl text-sm text-slate-300">
                  OptiCentra will use your loan comparison to identify
                  better-fit lender options.
                </p>
              </>
            ) : (
              <>
                <h3 className="mt-2 text-2xl font-bold">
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
                            goal: e.target.value as typeof leadForm.goal,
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
                    className="rounded-xl bg-emerald-500 px-6 py-3 text-sm font-bold text-black hover:bg-emerald-400"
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
              <h3 className="mt-2 text-2xl font-bold">{horizonYears}-Year Cost Comparison</h3>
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
                  <p className="text-sm font-bold text-white">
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