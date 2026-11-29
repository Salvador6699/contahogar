import { useState, useEffect, useMemo } from "react";
import {
  Transaction,
  TransactionType,
  FavoriteExpense,
} from "@/types/finance";
import { findSimilarCategory } from "@/lib/storage";
import {
  calculateAccountBalance,
  calculateTotalBalance,
  calculateTotalIncome,
  calculateTotalExpenses,
  calculateCategorySummaries,
  formatCurrency,
  calculatePastMonthsHistory,
  calculateSpendingPace,
  calculatePendingImpact,
  calculateIntramesDeficitAlerts,
  calculateFutureConfirmedSummary,
} from "@/lib/calculations";
import { useMonthFilter } from "@/hooks/useMonthFilter";
import BalanceCard from "@/components/BalanceCard";
import SavingsAccountHomePanel from "@/components/SavingsAccountHomePanel";
import SummaryCards from "@/components/SummaryCards";
import CategoryBreakdown from "@/components/CategoryBreakdown";
import TransactionModal from "@/components/TransactionModal";
import TransactionList from "@/components/TransactionList";
import AccountSelector from "@/components/AccountSelector";
import QuickAmountModal from "@/components/QuickAmountModal";
import { VoiceButton } from "@/components/VoiceButton";
import { format, parseISO, addMonths, subMonths } from "date-fns";
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  BarChart3,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useNavigate } from '@tanstack/react-router';
import { useSearchParams } from '@/hooks/useSearchParams';
import { appToast as toast } from "@/lib/swal";

import { DndContext, closestCenter, KeyboardSensor, PointerSensor, useSensor, useSensors, DragEndEvent } from '@dnd-kit/core';
import { arrayMove, SortableContext, sortableKeyboardCoordinates, rectSortingStrategy } from '@dnd-kit/sortable';
import { SortableWidget } from "@/components/SortableWidget";
import { useAccounts } from "@/hooks/useAccounts";
import { useTransactions } from "@/hooks/useTransactions";
import { useCategories } from "@/hooks/useCategories";
import { usePlanning } from "@/hooks/usePlanning";
import { useLoans } from "@/hooks/useLoans";
import { useFavorites } from "@/hooks/useFavorites";
import { HomeCompactPulse } from "@/components/HomeCompactPulse";
import { PushPermissionBanner } from "@/components/PushPermissionBanner";
import { useFeatureFlags } from "@/hooks/useFeatureFlags";

const Index = () => {
  const navigate = useNavigate();
  const { flags } = useFeatureFlags();
  const isCompactHome = flags.exp_compact_home;

  const { accounts, isLoading: accountsLoading } = useAccounts();
  const { transactions, addTransaction: rqAddTransaction, updateTransaction: rqUpdateTransaction, deleteTransaction: rqDeleteTransaction, isLoading: transactionsLoading } = useTransactions();
  const { categories, addCategory: rqAddCategory } = useCategories();
  const { budgets } = usePlanning();

  const data = useMemo(() => ({
    accounts,
    transactions,
    categories,
    budgets,
  }), [accounts, transactions, categories, budgets]);

  const [isTransactionModalOpen, setIsTransactionModalOpen] = useState(false);
  const [transactionType, setTransactionType] = useState<TransactionType>("expense");
  const [editingTransaction, setEditingTransaction] = useState<Transaction | null>(null);
  const [searchParams, setSearchParams] = useSearchParams();
  const [selectedMonth, setSelectedMonth] = useState<string | null>(
    searchParams.get("month"),
  );
  const [selectedAccount, setSelectedAccount] = useState<string | "total">(
    "total",
  );
  const [isQuickAmountModalOpen, setIsQuickAmountModalOpen] = useState(false);
  const [activeQuickFavorite, setActiveQuickFavorite] =
    useState<FavoriteExpense | null>(null);
  const [upcomingFilter, setUpcomingFilter] = useState<'all' | 'expense' | 'income'>('all');

  const { favorites, deleteFavorite } = useFavorites();
  const { applyFractionatedTransaction } = useLoans();

  const [widgetOrder, setWidgetOrder] = useState<string[]>(() => {
    const defaultOrder = ["summaries", "upcoming", "categories", "transactions"];
    const saved = localStorage.getItem("homeWidgetOrder");
    if (saved) {
      try {
        const parsed = JSON.parse(saved) as string[];
        // Migrar 'charts' antiguo a los nuevos y limpiar 'diagnosis' si existiese
        let migrated = parsed
          .flatMap(item => item === "charts" ? ["upcoming", "categories"] : item)
          .filter(item => item !== "diagnosis");
        
        // Asegurar que no falte ninguno de los por defecto
        const missing = defaultOrder.filter(w => !migrated.includes(w));
        migrated = [...migrated, ...missing];
        
        // Limpiar inválidos
        migrated = migrated.filter(w => defaultOrder.includes(w));
        
        return migrated;
      } catch {
        // Fallback al orden por defecto si el parsing falla
      }
    }
    return defaultOrder;
  });

  const sensors = useSensors(
    useSensor(PointerSensor, {
        activationConstraint: {
            distance: 5,
        }
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (over && active.id !== over.id) {
      setWidgetOrder((items) => {
        const oldIndex = items.indexOf(active.id as string);
        const newIndex = items.indexOf(over.id as string);
        const newOrder = arrayMove(items, oldIndex, newIndex);
        localStorage.setItem("homeWidgetOrder", JSON.stringify(newOrder));
        return newOrder;
      });
    }
  };

  const {
    filteredTransactions,
    isCurrentMonth,
    selectedMonthLabel,
    currentMonthKey,
  } = useMonthFilter(data.transactions, selectedMonth);

  const history = useMemo(() => {
    const baseDate = selectedMonth
      ? parseISO(selectedMonth + "-01")
      : new Date();
    return calculatePastMonthsHistory(
      data.transactions,
      selectedAccount === "total" ? undefined : selectedAccount,
      6,
      baseDate,
    );
  }, [data.transactions, selectedAccount, selectedMonth]);

  useEffect(() => {
    let paramsChanged = false;
    const newParams = new URLSearchParams(searchParams);

    // Handle month selection from History
    const monthParam = searchParams.get("month");
    if (monthParam) {
      setSelectedMonth(monthParam);
      newParams.delete("month");
      paramsChanged = true;
    }

    // Handle quick-add from navigation
    const action = searchParams.get("action");
    if (action === "add-expense") {
      openExpenseModal();
      newParams.delete("action");
      paramsChanged = true;
    } else if (action === "add-income") {
      openIncomeModal();
      newParams.delete("action");
      paramsChanged = true;
    } else if (action === "quick-expense") {
      const favId = searchParams.get("id");
      const fav = favorites.find((f) => f.id === favId);
      if (fav) {
        setActiveQuickFavorite(fav);
        setIsQuickAmountModalOpen(true);
      }
      newParams.delete("action");
      newParams.delete("id");
      paramsChanged = true;
    }

    if (paramsChanged) {
      setSearchParams(newParams);
    }
  }, [searchParams, setSearchParams, favorites]);

  const handleAddTransaction = async (
    transaction: Omit<Transaction, "id">,
    copyToNextMonth?: boolean,
    fractionationData?: { isFractionated: boolean; installments: number; installmentAmount: number; firstInstallmentDate: string; setupFee: number; setupFeeDate: string; }
  ) => {

    if (editingTransaction) {
      if (fractionationData?.isFractionated) {
        await applyFractionatedTransaction({ transaction, fractionationData, editingId: editingTransaction.id });
      } else {
        await rqUpdateTransaction({ ...transaction, id: editingTransaction.id });
      }
    } else {
      if (fractionationData?.isFractionated) {
        await applyFractionatedTransaction({ transaction, fractionationData });
      } else {
        await rqAddTransaction(transaction);
      }
    }

    setEditingTransaction(null);

    if (copyToNextMonth) {
      const currentDate = new Date(transaction.date);
      const nextMonth = new Date(
        currentDate.getFullYear(),
        currentDate.getMonth() + 1,
        currentDate.getDate(),
      );
      const nextMonthTransaction: Omit<Transaction, "id"> = {
        ...transaction,
        date: nextMonth.toISOString().split("T")[0],
        isPending: true,
      };
      await rqAddTransaction(nextMonthTransaction);
    }

    // Add category using React Query
    const catExists = categories.some(c => (typeof c === "string" ? c : c.name) === transaction.category);
    if (!catExists) {
        await rqAddCategory(transaction.category);
    }
    
    setIsTransactionModalOpen(false);
    toast.success(editingTransaction ? "Transacción actualizada" : "Transacción guardada");
  };

  const handleQuickAdd = (fav: FavoriteExpense) => {
    setActiveQuickFavorite(fav);
    setIsQuickAmountModalOpen(true);
  };

  const handleSaveQuickAmount = async (amount: number, accountId: string) => {
    if (!activeQuickFavorite) return;

    const rawLabel = (activeQuickFavorite.description || activeQuickFavorite.name || "").trim();
    const normLabel = rawLabel.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    const normCat = activeQuickFavorite.category.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    const isRedundant =
      !normLabel ||
      normLabel === normCat ||
      (normCat === "supermercado" && (normLabel === "compra" || normLabel === "compras"));

    const newTransaction: Omit<Transaction, "id"> = {
      date: format(new Date(), "yyyy-MM-dd"),
      amount: amount,
      category: activeQuickFavorite.category,
      type: activeQuickFavorite.type,
      accountId: accountId,
      description: isRedundant ? "" : rawLabel,
      tags: isRedundant ? [] : [rawLabel],
    };
    
    await rqAddTransaction(newTransaction);

    toast.success(`${activeQuickFavorite.name} registrado: ${formatCurrency(amount)}`);
    setIsQuickAmountModalOpen(false);
    setActiveQuickFavorite(null);
  };

  const handleEditTransaction = (transaction: Transaction) => {
    // Si es un recibo futuro (pendiente) generado de forma autónoma por una hipoteca/préstamo
    if (transaction.isPending && transaction.id.startsWith("rec_loan_")) {
      toast.info(
        "Este recibo futuro se gestiona de forma autónoma desde Gastos Fijos y Préstamos. Te redirigimos allí..."
      );
      navigate({ to: "/gastos-fijos", search: { tab: "loans" } } as any);
      return;
    }

    // Si es un gasto/ingreso futuro (pendiente) proveniente de una regla de gasto fijo automatizado
    if (transaction.isPending && transaction.id.startsWith("rec_")) {
      const parts = transaction.id.split("_");
      const ruleId = parts.length >= 2 ? parts[1] : null;
      toast.info(
        transaction.type === "expense"
          ? "Este gasto futuro forma parte de una regla de gasto fijo automatizado. Te redirigimos para modificar la regla..."
          : "Este ingreso futuro forma parte de una regla automatizada. Te redirigimos para modificar la regla..."
      );
      navigate({ to: "/gastos-fijos", search: (ruleId ? { editRuleId: ruleId } : {}) } as any);
      return;
    }

    setEditingTransaction(transaction);
    setTransactionType(transaction.type);
    setIsTransactionModalOpen(true);
  };

  const handleDeleteTransaction = async (id: string) => {
    await rqDeleteTransaction(id);
    toast.success("Transacción eliminada");
  };



  const handleConfirmTransaction = async (transaction: Transaction) => {
    // Check for linked account
    const account = data.accounts.find((a) => a.id === transaction.accountId);
    let finalAccountId = transaction.accountId;
    if (account && account.linkedAccountId) {
      finalAccountId = account.linkedAccountId;
    }

    await rqUpdateTransaction({
      ...transaction,
      isPending: false,
      accountId: finalAccountId,
    });

    toast.success(transaction.type === "expense" ? "Gasto confirmado" : "Ingreso confirmado");
  };

  const handleToggleIgnoreTransaction = async (transaction: Transaction) => {
    await rqUpdateTransaction({
      ...transaction,
      isIgnored: !transaction.isIgnored
    });
  };

  const openExpenseModal = () => {
    setEditingTransaction(null);
    setTransactionType("expense");
    setIsTransactionModalOpen(true);
  };

  const openIncomeModal = () => {
    setEditingTransaction(null);
    setTransactionType("income");
    setIsTransactionModalOpen(true);
  };

  const handleVoiceResult = async (result: { type: 'income' | 'expense' | 'transfer', accountId: string, toAccountId?: string, amount: number; description: string }) => {
    if (result.type === 'transfer') {
      const date = new Date().toISOString().split("T")[0];
      const pairUuid = crypto.randomUUID();
      
      // Gasto en la cuenta origen
      await rqAddTransaction({
        id: `trf_exp_${pairUuid}`,
        date,
        amount: result.amount,
        category: "Transferencia",
        type: "expense",
        accountId: result.accountId,
        description: `A ${data.accounts.find(a => a.id === result.toAccountId)?.name}`
      });
      
      // Ingreso en la cuenta destino
      await rqAddTransaction({
        id: `trf_inc_${pairUuid}`,
        date,
        amount: result.amount,
        category: "Transferencia",
        type: "income",
        accountId: result.toAccountId!,
        description: `De ${data.accounts.find(a => a.id === result.accountId)?.name}`
      });
      
      toast.success("Transferencia guardada");
      return;
    }

    const matchedCategory = findSimilarCategory(result.description, data.categories) || result.description;
    
    sessionStorage.setItem(`transactionDraft_${result.type}`, JSON.stringify({
      amount: result.amount > 0 ? result.amount.toString() : "",
      category: matchedCategory,
      description: result.description,
      accountId: result.accountId
    }));
    
    if (result.type === 'income') {
      openIncomeModal();
    } else {
      openExpenseModal();
    }
  };

  // Determine the month key for balance calculations
  const balanceMonthKey = selectedMonth || currentMonthKey;

  // Calculate balances for each account (filtered up to selected month)
  const accountBalances = data.accounts.map((account) => {
    const bal = calculateAccountBalance(
      account,
      data.transactions,
      false,
      balanceMonthKey,
    );
    const pendingImpact = calculatePendingImpact(
      data.transactions,
      balanceMonthKey,
      account.id,
    );
    return {
      account,
      balance: bal,
      projectedBalance: Number((bal + pendingImpact).toFixed(2)),
    };
  });

  // Total balances
  const totalBalance = calculateTotalBalance(
    data.accounts,
    data.transactions,
    false,
    balanceMonthKey,
  );
  const totalProjectedBalance = accountBalances
    .filter(ab => !ab.account.excludeFromTotals)
    .reduce((sum, ab) => sum + ab.projectedBalance, 0);
  const savingsBalance = accountBalances
    .filter((ab) => ab.account.excludeFromTotals)
    .reduce((sum, ab) => sum + ab.balance, 0);

  const intramesAlerts = useMemo(
    () =>
      calculateIntramesDeficitAlerts(
        data.accounts,
        data.transactions,
        balanceMonthKey,
      ),
    [data.accounts, data.transactions, balanceMonthKey],
  );

  const futureConfirmed = useMemo(
    () =>
      isCurrentMonth
        ? calculateFutureConfirmedSummary(
            data.transactions,
            currentMonthKey,
            data.accounts,
            selectedAccount === "total" ? undefined : selectedAccount,
          )
        : undefined,
    [isCurrentMonth, data.transactions, currentMonthKey, data.accounts, selectedAccount],
  );

  // Selected account balance
  const selectedAccountObj =
    selectedAccount === "total"
      ? undefined
      : data.accounts.find((a) => a.id === selectedAccount);
  const isSavingsAccountSelected = Boolean(selectedAccountObj?.excludeFromTotals);

  let balance = totalBalance;
  let projectedBalance = totalProjectedBalance;
  if (selectedAccount !== "total") {
    const selected = accountBalances.find(
      (ab) => ab.account.id === selectedAccount,
    );
    if (selected) {
      balance = selected.balance;
      projectedBalance = selected.projectedBalance;
    }
  }

  // Exclude transfers from summaries and lists
  const nonTransferTransactions = filteredTransactions.filter(
    (t) => t.category !== "Transferencia",
  );

  // Resolve account filter (undefined = all accounts)
  const accountFilter =
    selectedAccount === "total" ? undefined : selectedAccount;

  // Monthly filtered calculations — respect selected account
  const totalIncome = calculateTotalIncome(
    nonTransferTransactions,
    accountFilter,
    false,
  );
  const totalExpenses = calculateTotalExpenses(
    nonTransferTransactions,
    accountFilter,
    false,
  );
  const expenseCategories = calculateCategorySummaries(
    nonTransferTransactions,
    "expense",
    accountFilter,
    false,
  );
  const incomeCategories = calculateCategorySummaries(
    nonTransferTransactions,
    "income",
    accountFilter,
    false,
  );

  // Chart categories — same filter
  const chartExpenseCategories = calculateCategorySummaries(
    nonTransferTransactions,
    "expense",
    accountFilter,
    false,
  );

  // Pending/future transactions — respect selected account
  const pendingExpenseCategories = calculateCategorySummaries(
    nonTransferTransactions,
    "expense",
    accountFilter,
    true,
  );
  const pendingIncomeCategories = calculateCategorySummaries(
    nonTransferTransactions,
    "income",
    accountFilter,
    true,
  );

  // Separate transactions: regular (non-pending) sorted by most recent, pending sorted by closest date
  const regularTransactions = nonTransferTransactions
    .filter(
      (t) => !t.isPending && !t.isIgnored && (!accountFilter || t.accountId === accountFilter),
    )
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

  const pendingTransactions = nonTransferTransactions
    .filter(
      (t) => t.isPending && (!accountFilter || t.accountId === accountFilter),
    )
    .sort((a, b) => {
      const dateDiff = new Date(a.date).getTime() - new Date(b.date).getTime();
      if (dateDiff !== 0) return dateDiff;
      if (b.amount !== a.amount) return b.amount - a.amount;
      return (a.description || "").localeCompare(b.description || "");
    });

  const hasPendingExpenses = pendingExpenseCategories.length > 0;
  const hasPendingIncomes = pendingIncomeCategories.length > 0;
  const hasAnyPending = hasPendingExpenses || hasPendingIncomes;

  const pendingExpenseTransactions = useMemo(
    () => pendingTransactions.filter((t) => t.type === "expense"),
    [pendingTransactions]
  );
  const pendingIncomeTransactions = useMemo(
    () => pendingTransactions.filter((t) => t.type === "income"),
    [pendingTransactions]
  );

  const activeUpcomingFilter = useMemo(() => {
    if (hasPendingExpenses && hasPendingIncomes) {
      return upcomingFilter;
    }
    if (hasPendingExpenses) return 'expense';
    if (hasPendingIncomes) return 'income';
    return 'all';
  }, [hasPendingExpenses, hasPendingIncomes, upcomingFilter]);

  const upcomingTitle = useMemo(() => {
    if (hasPendingExpenses && hasPendingIncomes) return "Movimientos Futuros";
    if (hasPendingIncomes) return "Próximos Cobros";
    return "Próximos Pagos";
  }, [hasPendingExpenses, hasPendingIncomes]);

  const hasAnyData =
    expenseCategories.length > 0 ||
    incomeCategories.length > 0 ||
    hasAnyPending;

  // History and Pace for trends
  const baseDate = useMemo(
    () => (selectedMonth ? parseISO(selectedMonth + "-01") : new Date()),
    [selectedMonth],
  );
  const spendingPace = isCurrentMonth
    ? calculateSpendingPace(data.transactions, accountFilter)
    : undefined;

  const handlePrevMonth = () => {
    const current = parseISO((selectedMonth || currentMonthKey) + "-01");
    const prevMonth = subMonths(current, 1);
    setSelectedMonth(format(prevMonth, "yyyy-MM"));
  };

  const handleNextMonth = () => {
    const current = parseISO((selectedMonth || currentMonthKey) + "-01");
    const nextMonth = addMonths(current, 1);
    setSelectedMonth(format(nextMonth, "yyyy-MM"));
  };

  const handleBackToCurrentMonth = () => {
    setSelectedMonth(null);
  };

  if (accountsLoading || transactionsLoading) {
    return <div className="p-8 text-center text-muted-foreground animate-pulse">Cargando datos...</div>;
  }

  const visibleWidgets = widgetOrder.filter((id) => {
    if (id === "upcoming") return hasAnyPending;
    if (id === "categories") return expenseCategories.length > 0;
    return true;
  });

  const getWidgetSpanClass = (id: string, idx: number) => {
    if (id === "summaries") return "lg:col-span-2";
    let runStart = idx;
    while (runStart > 0 && visibleWidgets[runStart - 1] !== "summaries") {
      runStart -= 1;
    }
    const indexInRun = idx - runStart;
    const isEndOfRun =
      idx === visibleWidgets.length - 1 || visibleWidgets[idx + 1] === "summaries";
    if (isEndOfRun && indexInRun % 2 === 0) {
      return "lg:col-span-2";
    }
    return "lg:col-span-1";
  };

  const WIDGET_COMPONENTS: Record<string, React.ReactNode> = {
    summaries: (
      <div className="w-full">
        <SummaryCards
          totalIncome={totalIncome}
          totalExpenses={totalExpenses}
          history={history}
          spendingPace={spendingPace}
          transactions={regularTransactions}
          onEditTransaction={handleEditTransaction}
          onDeleteTransaction={handleDeleteTransaction}
        />
      </div>
    ),
    upcoming: hasAnyPending ? (
      <div className="w-full">
        <div className="bg-white dark:bg-card rounded-[32px] p-6 shadow-md hover:shadow-lg transition-all duration-300 border border-white/20 dark:border-white/5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-6">
            <div className="flex items-center gap-2">
              <Calendar className="w-5 h-5 text-muted-foreground" />
              <h3 className="text-sm font-bold uppercase tracking-widest text-muted-foreground">
                {upcomingTitle}
              </h3>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              {hasPendingExpenses && hasPendingIncomes && (
                <div className="flex p-1 bg-muted/60 dark:bg-muted/30 rounded-xl">
                  <button
                    type="button"
                    onClick={() => setUpcomingFilter('all')}
                    className={cn(
                      "px-2.5 py-1 text-xs font-bold rounded-lg transition-all",
                      activeUpcomingFilter === 'all'
                        ? "bg-white dark:bg-card text-foreground shadow-sm"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    Todos ({pendingTransactions.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setUpcomingFilter('expense')}
                    className={cn(
                      "px-2.5 py-1 text-xs font-bold rounded-lg transition-all flex items-center gap-1.5",
                      activeUpcomingFilter === 'expense'
                        ? "bg-white dark:bg-card text-expense shadow-sm"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    <span className="w-2 h-2 rounded-full bg-expense" />
                    Gastos ({pendingExpenseTransactions.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setUpcomingFilter('income')}
                    className={cn(
                      "px-2.5 py-1 text-xs font-bold rounded-lg transition-all flex items-center gap-1.5",
                      activeUpcomingFilter === 'income'
                        ? "bg-white dark:bg-card text-income shadow-sm"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    <span className="w-2 h-2 rounded-full bg-income" />
                    Ingresos ({pendingIncomeTransactions.length})
                  </button>
                </div>
              )}
              <Button
                variant="ghost"
                size="sm"
                onClick={() => navigate({ to: '/proximos' })}
                className="text-xs font-bold text-muted-foreground hover:text-foreground"
              >
                Ver todos
              </Button>
            </div>
          </div>

          <div className="space-y-6">
            {(activeUpcomingFilter === 'all' || activeUpcomingFilter === 'expense') && hasPendingExpenses && (
              <CategoryBreakdown
                categories={pendingExpenseCategories}
                type="expense"
                isPending={true}
                transactions={pendingTransactions}
                onEditTransaction={handleEditTransaction}
                onDeleteTransaction={handleDeleteTransaction}
                onConfirmTransaction={handleConfirmTransaction}
                onToggleIgnoreTransaction={handleToggleIgnoreTransaction}
                categoryCatalog={data.categories}
                accounts={data.accounts}
                baseDate={baseDate}
              />
            )}

            {activeUpcomingFilter === 'all' && hasPendingExpenses && hasPendingIncomes && (
              <div className="border-t border-border/40" />
            )}

            {(activeUpcomingFilter === 'all' || activeUpcomingFilter === 'income') && hasPendingIncomes && (
              <CategoryBreakdown
                categories={pendingIncomeCategories}
                type="income"
                isPending={true}
                transactions={pendingTransactions}
                onEditTransaction={handleEditTransaction}
                onDeleteTransaction={handleDeleteTransaction}
                onConfirmTransaction={handleConfirmTransaction}
                onToggleIgnoreTransaction={handleToggleIgnoreTransaction}
                categoryCatalog={data.categories}
                accounts={data.accounts}
                baseDate={baseDate}
              />
            )}
          </div>

          {pendingTransactions.length > 3 && (
            <Button
              variant="ghost"
              className="w-full mt-4 text-xs font-bold text-muted-foreground hover:text-foreground"
              onClick={() => navigate({ to: '/proximos' })}
            >
              Ver todos en Próximos ({pendingTransactions.length})
            </Button>
          )}
        </div>
      </div>
    ) : <div className="hidden"></div>,
    categories: expenseCategories.length > 0 ? (
      <div className="w-full">
        <div className="bg-white dark:bg-card rounded-[32px] p-6 shadow-md hover:shadow-lg transition-all duration-300 border border-white/20 dark:border-white/5">
           <div className="flex items-center gap-2 mb-4">
             <BarChart3 className="w-5 h-5 text-muted-foreground" />
             <h3 className="text-sm font-bold uppercase tracking-widest text-muted-foreground">Gastos por Categoría</h3>
           </div>
           <CategoryBreakdown
              categories={expenseCategories}
              type="expense"
              isPending={false}
              categoryCatalog={data.categories}
              transactions={data.transactions}
              selectedAccount={accountFilter}
              baseDate={baseDate}
              budgets={data.budgets}
              onEditTransaction={handleEditTransaction}
              onDeleteTransaction={handleDeleteTransaction}
            />
        </div>
      </div>
    ) : <div className="hidden"></div>,
    transactions: (
      <div className="bg-white dark:bg-card rounded-3xl p-6 shadow-sm border border-border/50 w-full">
        <div className="flex items-center justify-between mb-6">
           <h3 className="text-lg font-bold">Últimos Movimientos</h3>
           <Button variant="ghost" size="sm" onClick={() => navigate({ to: '/historial' })} className="text-xs font-bold">Ver historial</Button>
        </div>
        
        <TransactionList
          transactions={regularTransactions}
          onEdit={handleEditTransaction}
          onDelete={handleDeleteTransaction}
        />

        {/* Empty State */}
        {!hasAnyData && (
          <div className="text-center py-12 border border-dashed border-border rounded-2xl mt-4">
            <p className="text-muted-foreground text-lg font-bold">
              Aún no hay transacciones registradas.
            </p>
            <p className="text-muted-foreground mt-2 text-sm">
              Usa los botones de Añadir Gasto o Ingreso arriba.
            </p>
          </div>
        )}
      </div>
    )
  };

  return (
    <>
      <div className={cn("w-full", isCompactHome && "tabular-nums")}>
        <div className="w-full max-w-full mx-auto px-4 lg:px-12 py-6 sm:py-8 transition-all duration-500 pb-32">
          <PushPermissionBanner />
          <div className="mb-3 sm:mb-4">
            {/* Month Navigator Header */}
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
              <div className="flex items-center gap-2 mx-auto sm:mx-0 bg-white dark:bg-card p-1.5 rounded-full shadow-sm border border-border/50">
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8 rounded-full hover:bg-muted"
                  onClick={handlePrevMonth}
                >
                  <ChevronLeft className="w-4 h-4" />
                </Button>
                <div className="flex flex-col items-center min-w-[100px] px-2 cursor-default">
                  <span className="text-sm font-bold text-primary capitalize leading-tight">
                    {selectedMonthLabel}
                  </span>
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8 rounded-full hover:bg-muted"
                  onClick={handleNextMonth}
                >
                  <ChevronRight className="w-4 h-4" />
                </Button>
                {!isCurrentMonth && (
                  <Button
                    variant="default"
                    size="sm"
                    onClick={handleBackToCurrentMonth}
                    className="h-8 rounded-full text-xs ml-1"
                  >
                    Hoy
                  </Button>
                )}
              </div>
            </div>
          </div>

          {/* Account Selector */}
          <div className="mb-3">
            <AccountSelector
              selectedAccount={selectedAccount}
              onSelectAccount={setSelectedAccount}
              accounts={data.accounts}
              accountBalances={accountBalances}
            />
          </div>

          {isSavingsAccountSelected && selectedAccountObj ? (
            <SavingsAccountHomePanel
              account={selectedAccountObj}
              balance={balance}
              accounts={data.accounts}
              transactions={data.transactions}
              selectedMonthKey={balanceMonthKey}
              selectedMonthLabel={selectedMonthLabel}
              compact={isCompactHome}
              onEditTransaction={handleEditTransaction}
            />
          ) : (
            <div className={cn("flex flex-col mb-8", isCompactHome ? "gap-4 lg:gap-6" : "gap-6 lg:gap-8")}>
              {/* Top Row: Hero Balance */}
              <div className="w-full">
                <BalanceCard
                  balance={balance}
                  projectedBalance={projectedBalance}
                  savingsBalance={savingsBalance}
                  compact={isCompactHome}
                  isTotalSelected={selectedAccount === "total"}
                  selectedAccountName={selectedAccountObj?.name}
                  isCurrentMonth={isCurrentMonth}
                  accounts={data.accounts}
                  transactions={data.transactions}
                  budgets={data.budgets}
                  futureConfirmed={futureConfirmed}
                  onJumpToMonth={(monthKey) => setSelectedMonth(monthKey)}
                />
              </div>

              <HomeCompactPulse
                transactions={data.transactions}
                categories={data.categories}
                budgets={data.budgets}
                accounts={data.accounts}
                intramesAlerts={intramesAlerts}
                monthKey={balanceMonthKey}
                isCurrentMonth={isCurrentMonth}
                selectedAccount={selectedAccount}
                onSelectAccount={setSelectedAccount}
              />

              {/* Draggable Widgets Area */}
              <DndContext 
                sensors={sensors}
                collisionDetection={closestCenter}
                onDragEnd={handleDragEnd}
              >
                <SortableContext 
                  items={visibleWidgets}
                  strategy={rectSortingStrategy}
                >
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start mb-8 pb-24 w-full">
                    {visibleWidgets.map((id, idx) => (
                      <SortableWidget key={id} id={id} className={getWidgetSpanClass(id, idx)}>
                        {WIDGET_COMPONENTS[id]}
                      </SortableWidget>
                    ))}
                  </div>
                </SortableContext>
              </DndContext>
            </div>
          )}
        </div>

        {/* Transaction Modal */}
        <TransactionModal
          isOpen={isTransactionModalOpen}
          onClose={() => {
            setIsTransactionModalOpen(false);
            setEditingTransaction(null);
          }}
          onSave={handleAddTransaction}
          type={transactionType}
          categories={data.categories}
          editingTransaction={editingTransaction}
          defaultAccountId={
            selectedAccount === "total" ? undefined : selectedAccount
          }
        />

        {/* Quick Amount Modal */}
        {activeQuickFavorite && (
          <QuickAmountModal
            isOpen={isQuickAmountModalOpen}
            onClose={() => {
              setIsQuickAmountModalOpen(false);
              setActiveQuickFavorite(null);
            }}
            onSave={handleSaveQuickAmount}
            categoryName={activeQuickFavorite.category}
            accountId={activeQuickFavorite.accountId}
            type={activeQuickFavorite.type}
            accounts={data.accounts}
            categories={data.categories}
            favoriteName={activeQuickFavorite.name}
            customIcon={activeQuickFavorite.customIcon}
            favoriteIcon={activeQuickFavorite.icon}
            defaultAmount={activeQuickFavorite.amount}
          />
        )}

        {/* Voice Assistant */}
        <VoiceButton accounts={data.accounts} onResult={handleVoiceResult} />
        
        {/* Mobile Navigation */}
      </div>
    </>
  );
};

export default Index;
