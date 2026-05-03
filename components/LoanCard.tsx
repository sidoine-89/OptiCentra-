import React from "react";

type LoanCardProps = {
  lenderName: string;
  apr: string;
  monthlyPayment: string;
  isBest: boolean;
  monthlyDelta: number;
  aprDelta: number;
};

const formatDelta = (value: number) => {
  const sign = value > 0 ? "+" : "";
  return `${sign}${value}`;
};

const LoanCard: React.FC<LoanCardProps> = ({
  lenderName,
  apr,
  monthlyPayment,
  isBest,
  monthlyDelta,
  aprDelta,
}) => {
  return (
    <div
      className={`p-5 rounded-2xl border transition ${
        isBest
          ? "border-emerald-500 bg-emerald-500/10 shadow-md shadow-emerald-500/10"
          : "border-slate-800 bg-[#111827] hover:border-slate-700"
      }`}
    >
      <div className="flex items-center justify-between">
        <h3 className="text-lg font-semibold tracking-tight text-white">{lenderName}</h3>
        {isBest && (
          <span className="text-xs bg-emerald-500 px-2 py-1 rounded text-black font-semibold">
            Best
          </span>
        )}
      </div>

      <div className="mt-2 space-y-1">
        <p className="text-sm text-slate-400">
          APR: <span className="text-white">{apr}</span>
        </p>

        <p className="text-sm text-slate-400">
          Monthly Payment:{" "}
          <span className="text-white">{monthlyPayment}</span>
        </p>

        <p className="text-sm text-slate-400">
          APR Δ:{" "}
          <span className="text-white">{formatDelta(aprDelta)}</span>
        </p>

        <p className="text-sm text-slate-400">
          Monthly Δ:{" "}
          <span className="text-white">{formatDelta(monthlyDelta)}</span>
        </p>

                {!isBest && (
          <p className="text-xs text-red-300">
            ▲ {formatDelta(monthlyDelta)} /mo higher than best
          </p>
        )}
      </div>
    </div>
  );
};

export default LoanCard;