import React from "react";

type LoanCardProps = {
  lenderName: string;
  apr: string;
  monthlyPayment: string;
  isBest: boolean;
};

const LoanCard: React.FC<LoanCardProps> = ({
  lenderName,
  apr,
  monthlyPayment,
  isBest,
}) => {
  return (
    <div
      className={`p-4 rounded-2xl border ${
        isBest
          ? "border-emerald-500 bg-emerald-500/10"
          : "border-slate-800 bg-[#111827]"
      }`}
    >
      <div className="flex items-center justify-between">
        <h3 className="text-lg font-bold">{lenderName}</h3>

        {isBest && (
          <span className="text-xs bg-emerald-500 px-2 py-1 rounded text-black font-bold">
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
      </div>
    </div>
  );
};

export default LoanCard;