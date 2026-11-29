import { useMemo, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { format, parseISO } from "date-fns";
import { es } from "date-fns/locale";
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  CheckCircle2,
  PiggyBank,
  Target,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { Account, Transaction } from "@/types/finance";
import { formatCurrency } from "@/lib/calculations";
import { calculateSavingsProvisions } from "@/lib/savingsCalculations";
import { usePlanning } from "@/hooks/usePlanning";
import { useRecurringRules } from "@/hooks/useRecurringRules";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

interface SavingsAccountHomePanelProps {
  account: Account;
  balance: number;
  accounts: Account[];
  transactions: Transaction[];
  selectedMonthKey: string;
  selectedMonthLabel: string;
  compact?: boolean;
  onEditTransaction?: (tx: Transaction) => void;
}

const SavingsAccountHomePanel = ({
  account,
  balance,
  accounts,
  transactions,
  selectedMonthKey,
  selectedMonthLabel,
  compact = false,
  onEditTransaction,
}: SavingsAccountHomePanelProps) => {
  const navigate = useNavigate();
  const { goals, savingsTimeframe, envelopeBalances } = usePlanning();
  const { rules: recurringRules } = useRecurringRules();
  const [showAllGoals, setShowAllGoals] = useState(false);
  const [txScope, setTxScope] = useState<"month" | "all">("all");

  const savingsAccountsCount = useMemo(
    () => accounts.filter((a) => a.excludeFromTotals).length,
    [accounts]
  );

  const {
    totalSavingsCapital,
    unifiedGoals,
    totalSuggestedMonthly,
    envelopesSummary,
  } = useMemo(
    () =>
      calculateSavingsProvisions(
        accounts,
        transactions,
        goals || [],
        recurringRules || [],
        savingsTimeframe,
        {
          useEnvelopeBalances: true,
          envelopeBalances,
        }
      ),
    [accounts, transactions, goals, recurringRules, savingsTimeframe, envelopeBalances]
  );

  const activeGoals = useMemo(
    () => unifiedGoals.filter((g) => !g.isIgnored),
    [unifiedGoals]
  );

  const visibleGoals = showAllGoals ? activeGoals : activeGoals.slice(0, 6);

  // All movements for this savings account (including transfers!)
  const accountTransactions = useMemo(() => {
    return transactions
      .filter((t) => t.accountId === account.id && !t.isPending && !t.isIgnored)
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [transactions, account.id]);

  const monthTransactions = useMemo(
    () => accountTransactions.filter((t) => t.date.startsWith(selectedMonthKey)),
    [accountTransactions, selectedMonthKey]
  );

  const monthStats = useMemo(() => {
    let added = 0;
    let withdrawn = 0;
    for (const t of monthTransactions) {
      if (t.type === "income") added += t.amount;
      else withdrawn += t.amount;
    }
    return {
      added: Number(added.toFixed(2)),
      withdrawn: Number(withdrawn.toFixed(2)),
      net: Number((added - withdrawn).toFixed(2)),
    };
  }, [monthTransactions]);

  const displayedTransactions = useMemo(() => {
    const base = txScope === "month" ? monthTransactions : accountTransactions;
    return base.slice(0, 15);
  }, [txScope, monthTransactions, accountTransactions]);

  const unplacedCapital = envelopesSummary.unassignedSavingsCapital;
  const barDenominator = totalSavingsCapital > 0 ? totalSavingsCapital : 1;

  return (
    <div className={cn("flex flex-col mb-8", compact ? "gap-4 lg:gap-6" : "gap-6 lg:gap-8")}>
      {/* Hero Savings Card */}
      <Card
        className={cn(
          "bg-gradient-to-br from-emerald-600 via-emerald-600 to-teal-700 text-white shadow-lg border border-white/15 overflow-hidden relative tabular-nums",
          compact ? "p-3.5 sm:p-5 rounded-[24px]" : "p-4 sm:p-6 rounded-[28px]"
        )}
      >
        <div className="absolute -top-6 -right-6 p-4 opacity-10 pointer-events-none">
          <PiggyBank className="w-40 h-40 transform rotate-12 text-white" />
        </div>
        <div className="absolute inset-0 bg-gradient-to-t from-black/15 to-transparent pointer-events-none" />

        <div className="relative z-10 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-stretch">
            {/* Left: Account balance & month delta */}
            <div className="md:col-span-7 flex flex-col justify-between gap-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-[0.15em] text-white/85">
                  <PiggyBank className="w-3.5 h-3.5" />
                  <span>Cuenta de Ahorro · {account.name}</span>
                </span>
                {savingsAccountsCount > 1 && (
                  <span className="rounded-full bg-white/15 px-2.5 py-0.5 text-[10px] font-bold text-white/90 border border-white/15">
                    Total ahorros: {formatCurrency(totalSavingsCapital)}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-3xl sm:text-4xl font-black tracking-tight drop-shadow-xs">
                  {formatCurrency(balance)}
                </p>

                <div className="bg-black/15 backdrop-blur-xs rounded-2xl px-3.5 py-2 border border-white/10 flex flex-col justify-center min-w-[175px]">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-white/75 capitalize">
                    Movimiento {selectedMonthLabel}
                  </span>
                  <div className="flex items-center gap-2 mt-0.5">
                    <span
                      className={cn(
                        "text-lg font-black leading-none",
                        monthStats.net < 0 ? "text-rose-200" : "text-white"
                      )}
                    >
                      {monthStats.net > 0 ? "+" : ""}
                      {formatCurrency(monthStats.net)}
                    </span>
                    {monthTransactions.length > 0 ? (
                      <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold bg-white/15 text-white/90">
                        {monthStats.net >= 0 ? (
                          <TrendingUp className="w-3 h-3 shrink-0" />
                        ) : (
                          <TrendingDown className="w-3 h-3 shrink-0" />
                        )}
                        <span>
                          {monthTransactions.length}{" "}
                          {monthTransactions.length === 1 ? "mov." : "movs."}
                        </span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold bg-white/10 text-white/75">
                        Sin cambios
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* Distribution bar */}
              {totalSavingsCapital > 0 && (
                <div className="space-y-1.5 pt-1">
                  <div className="h-2 w-full rounded-full bg-black/20 overflow-hidden flex">
                    {envelopesSummary.provisionsAllocated > 0 && (
                      <div
                        className="h-full bg-sky-300 transition-all"
                        style={{
                          width: `${Math.min(
                            100,
                            (envelopesSummary.provisionsAllocated / barDenominator) * 100
                          )}%`,
                        }}
                      />
                    )}
                    {envelopesSummary.manualGoalsAllocated > 0 && (
                      <div
                        className="h-full bg-violet-300 transition-all"
                        style={{
                          width: `${Math.min(
                            100,
                            (envelopesSummary.manualGoalsAllocated / barDenominator) * 100
                          )}%`,
                        }}
                      />
                    )}
                    {envelopesSummary.placedOutsideFilter > 0 && (
                      <div
                        className="h-full bg-amber-300 transition-all"
                        style={{
                          width: `${Math.min(
                            100,
                            (envelopesSummary.placedOutsideFilter / barDenominator) * 100
                          )}%`,
                        }}
                      />
                    )}
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] font-semibold text-white/85">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-sky-300" />
                      Provisiones: {formatCurrency(envelopesSummary.provisionsAllocated)}
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-violet-300" />
                      Metas: {formatCurrency(envelopesSummary.manualGoalsAllocated)}
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-white/40" />
                      Sin colocar: {formatCurrency(unplacedCapital)}
                    </span>
                  </div>
                </div>
              )}
            </div>

            {/* Right: Envelopes summary & quick actions */}
            <div className="md:col-span-5 flex flex-col justify-between gap-3 bg-white/12 backdrop-blur-md rounded-2xl p-3.5 border border-white/15">
              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-xl bg-black/15 p-2.5 border border-white/10">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-white/75">
                    Colocado
                  </p>
                  <p className="text-lg font-black text-white mt-0.5">
                    {formatCurrency(envelopesSummary.totalInEnvelopes)}
                  </p>
                </div>
                <div className="rounded-xl bg-black/15 p-2.5 border border-white/10">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-white/75">
                    Sin colocar
                  </p>
                  <p
                    className={cn(
                      "text-lg font-black mt-0.5",
                      unplacedCapital < -0.005 ? "text-rose-200" : "text-emerald-200"
                    )}
                  >
                    {formatCurrency(unplacedCapital)}
                  </p>
                </div>
              </div>

              {totalSuggestedMonthly > 0 && (
                <p className="text-xs text-white/85">
                  Aportación sugerida:{" "}
                  <strong className="font-black text-white">
                    {formatCurrency(totalSuggestedMonthly)}/mes
                  </strong>
                </p>
              )}

              <div className="flex items-center gap-2 pt-0.5">
                <Button
                  type="button"
                  size="sm"
                  onClick={() => navigate({ to: "/transferir" })}
                  className="flex-1 h-9 rounded-xl bg-white text-emerald-700 hover:bg-white/90 font-bold text-xs gap-1.5"
                >
                  <ArrowLeftRight className="w-3.5 h-3.5" />
                  <span>Transferir</span>
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => navigate({ to: "/ahorros" })}
                  className="flex-1 h-9 rounded-xl bg-white/15 hover:bg-white/25 text-white font-bold text-xs gap-1.5"
                >
                  <span>Ver Ahorros</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Button>
              </div>
            </div>
          </div>
        </div>
      </Card>

      {/* Two-column content: Envelopes/Goals + Savings Account Movements */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Metas y Provisiones */}
        <div className="bg-white dark:bg-card rounded-3xl p-5 sm:p-6 shadow-sm border border-border/50 flex flex-col gap-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Target className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
              <h3 className="text-base sm:text-lg font-bold">
                Metas y Provisiones ({activeGoals.length})
              </h3>
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => navigate({ to: "/ahorros" })}
              className="text-xs font-bold gap-1"
            >
              Gestionar
              <ArrowRight className="w-3.5 h-3.5" />
            </Button>
          </div>

          {activeGoals.length === 0 ? (
            <div className="text-center py-8 px-4 border border-dashed border-border rounded-2xl">
              <p className="text-sm font-semibold text-muted-foreground">
                No tienes metas ni provisiones activas en este horizonte.
              </p>
              <Button
                variant="outline"
                size="sm"
                onClick={() => navigate({ to: "/ahorros" })}
                className="mt-3 rounded-xl text-xs font-bold"
              >
                Configurar en Ahorros
              </Button>
            </div>
          ) : (
            <div className="space-y-3">
              {visibleGoals.map((goal) => {
                const pct =
                  goal.targetAmount > 0
                    ? Math.min(100, Math.round((goal.allocatedAmount / goal.targetAmount) * 100))
                    : 0;
                const isDone = goal.missingAmount <= 0.005;

                return (
                  <div
                    key={goal.id}
                    className="p-3.5 rounded-2xl border border-border/60 bg-muted/20 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-sm truncate">{goal.name}</span>
                          <Badge
                            variant="outline"
                            className={cn(
                              "text-[10px] px-1.5 py-0 font-bold",
                              goal.isVirtual
                                ? "border-sky-500/30 text-sky-600 dark:text-sky-400 bg-sky-500/10"
                                : "border-violet-500/30 text-violet-600 dark:text-violet-400 bg-violet-500/10"
                            )}
                          >
                            {goal.isVirtual ? "Provisión" : "Meta"}
                          </Badge>
                        </div>
                        {goal.deadline && (
                          <p className="text-[11px] text-muted-foreground flex items-center gap-1 mt-0.5">
                            <CalendarDays className="w-3 h-3" />
                            <span>
                              {format(parseISO(goal.deadline), "d MMM yyyy", { locale: es })}
                            </span>
                          </p>
                        )}
                      </div>

                      <div className="text-right shrink-0 tabular-nums">
                        <p className="text-sm font-black">
                          {formatCurrency(goal.allocatedAmount)}
                          <span className="text-xs font-medium text-muted-foreground">
                            {" "}
                            / {formatCurrency(goal.targetAmount)}
                          </span>
                        </p>
                        {isDone ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                            <CheckCircle2 className="w-3 h-3" />
                            Cubierta
                          </span>
                        ) : (
                          <span className="text-[11px] font-medium text-muted-foreground">
                            Faltan {formatCurrency(goal.missingAmount)}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="h-2 w-full rounded-full bg-muted overflow-hidden">
                      <div
                        className={cn(
                          "h-full rounded-full transition-all",
                          isDone
                            ? "bg-emerald-500"
                            : goal.isVirtual
                              ? "bg-sky-500"
                              : "bg-violet-500"
                        )}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}

              {activeGoals.length > 6 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setShowAllGoals((prev) => !prev)}
                  className="w-full text-xs font-bold text-muted-foreground"
                >
                  {showAllGoals
                    ? "Mostrar menos"
                    : `Ver todas (${activeGoals.length})`}
                </Button>
              )}
            </div>
          )}
        </div>

        {/* Movimientos de la cuenta (incluyendo transferencias) */}
        <div className="bg-white dark:bg-card rounded-3xl p-5 sm:p-6 shadow-sm border border-border/50 flex flex-col gap-4">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              <ArrowLeftRight className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
              <h3 className="text-base sm:text-lg font-bold">
                Movimientos de la cuenta
              </h3>
            </div>

            <div className="inline-flex rounded-xl bg-muted p-0.5 text-xs font-bold">
              <button
                type="button"
                onClick={() => setTxScope("all")}
                className={cn(
                  "px-2.5 py-1 rounded-lg transition-colors cursor-pointer",
                  txScope === "all"
                    ? "bg-background text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                Recientes
              </button>
              <button
                type="button"
                onClick={() => setTxScope("month")}
                className={cn(
                  "px-2.5 py-1 rounded-lg transition-colors cursor-pointer capitalize",
                  txScope === "month"
                    ? "bg-background text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                {selectedMonthLabel} ({monthTransactions.length})
              </button>
            </div>
          </div>

          {displayedTransactions.length === 0 ? (
            <div className="text-center py-8 px-4 border border-dashed border-border rounded-2xl">
              <p className="text-sm font-semibold text-muted-foreground">
                {txScope === "month"
                  ? `No hay aportaciones ni retiradas en ${selectedMonthLabel}.`
                  : "Aún no hay movimientos registrados en esta cuenta de ahorro."}
              </p>
              {txScope === "month" && accountTransactions.length > 0 && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setTxScope("all")}
                  className="mt-3 rounded-xl text-xs font-bold"
                >
                  Ver movimientos recientes
                </Button>
              )}
            </div>
          ) : (
            <div className="divide-y divide-border/50">
              {displayedTransactions.map((tx) => {
                const isDeposit = tx.type === "income";
                return (
                  <button
                    key={tx.id}
                    type="button"
                    onClick={() => onEditTransaction?.(tx)}
                    className="w-full py-3 flex items-center justify-between gap-3 text-left hover:bg-muted/30 px-2 -mx-2 rounded-xl transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={cn(
                          "w-9 h-9 rounded-xl flex items-center justify-center shrink-0",
                          isDeposit
                            ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                            : "bg-rose-500/15 text-rose-600 dark:text-rose-400"
                        )}
                      >
                        {isDeposit ? (
                          <ArrowDownLeft className="w-4 h-4" />
                        ) : (
                          <ArrowUpRight className="w-4 h-4" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-bold truncate">
                          {tx.description || tx.category}
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                          {format(parseISO(tx.date), "d MMM yyyy", { locale: es })} · {tx.category}
                        </p>
                      </div>
                    </div>

                    <span
                      className={cn(
                        "text-sm font-black tabular-nums shrink-0",
                        isDeposit
                          ? "text-emerald-600 dark:text-emerald-400"
                          : "text-rose-600 dark:text-rose-400"
                      )}
                    >
                      {isDeposit ? "+" : "-"}
                      {formatCurrency(tx.amount)}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default SavingsAccountHomePanel;
