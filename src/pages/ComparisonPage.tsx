import { useState, useEffect, useMemo } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { Scale, AlertCircle, CheckCircle, TrendingDown, TrendingUp, Plus, Minus, Trash2, Save, Building2, Banknote, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Transaction } from '@/types/finance';
import { getCategorySuggestions } from '@/lib/storage';
import { formatCurrency, calculateAccountBalance } from '@/lib/calculations';
import { appToast as toast } from "@/lib/swal";
import { useAccounts } from '@/hooks/useAccounts';
import { useTransactions } from '@/hooks/useTransactions';
import { useCategories } from '@/hooks/useCategories';
import { useScrollOnFocus } from '@/hooks/useScrollOnFocus';
import { SmartReconcilePanel } from '@/components/SmartReconcilePanel';
import { HistoryTemplateSuggestion } from '@/lib/smartReconcile';
import { withKeyboardClose, parseAmount } from '@/lib/utils';

interface Adjustment {
    id: string;
    type: 'income' | 'expense';
    amount: number;
    category: string;
    description?: string;
}

const ComparisonPage = () => {
    const navigate = useNavigate();
    const scrollOnFocus = useScrollOnFocus();
    const [showSmartReconcile, setShowSmartReconcile] = useState(false);
    const { accounts, isLoading: isAccLoading } = useAccounts();
    const { transactions, addTransaction: rqAddTransaction, updateTransaction: rqUpdateTransaction, isLoading: isTxLoading } = useTransactions();
    const { categories, isLoading: isCatLoading } = useCategories();

    const [activeAccountId, setActiveAccountId] = useState('');
    const [realBalances, setRealBalances] = useState<Record<string, string>>({});
    const [adjustments, setAdjustments] = useState<Record<string, Adjustment[]>>({});
    const [stagedPending, setStagedPending] = useState<Record<string, Transaction[]>>({});
    const [newAmount, setNewAmount] = useState('');
    const [newCategory, setNewCategory] = useState('');
    const [newDescription, setNewDescription] = useState('');
    const [suggestions, setSuggestions] = useState<string[]>([]);
    const [showSuggestions, setShowSuggestions] = useState(false);

    // Initialize with first account
    useEffect(() => {
        if (accounts.length > 0 && !activeAccountId) {
            setActiveAccountId(accounts[0].id);
        }
    }, [accounts, activeAccountId]);

    useEffect(() => {
        setShowSmartReconcile(false);
    }, [activeAccountId]);

    useEffect(() => {
        const newRealBalances: Record<string, string> = {};
        const newAdjustments: Record<string, Adjustment[]> = {};
        accounts.forEach(account => {
            newRealBalances[account.id] = '';
            newAdjustments[account.id] = [];
        });
        setRealBalances(newRealBalances);
        setAdjustments(newAdjustments);
    }, [accounts]);

    useEffect(() => {
        if (newCategory) {
            // categories might be strings or Category objects depending on how getCategorySuggestions is implemented, 
            // but the storage one takes the full list.
            const filtered = getCategorySuggestions(newCategory, categories);
            setSuggestions(filtered);
            setShowSuggestions(filtered.length > 0 && newCategory.length > 0);
        } else {
            setSuggestions([]);
            setShowSuggestions(false);
        }
    }, [newCategory, categories]);

    const currentAccount = accounts.find(a => a.id === activeAccountId);
    const currentBalance = currentAccount ? calculateAccountBalance(currentAccount, transactions) : 0;
    const realBalance = realBalances[activeAccountId] || '';

    const addAdjustment = (type: 'income' | 'expense') => {
        const amount = parseAmount(newAmount);
        if (amount > 0 && newCategory.trim() && activeAccountId) {
            const adjustment: Adjustment = {
                id: crypto.randomUUID(),
                type,
                amount,
                category: newCategory.trim(),
                description: newDescription.trim() || undefined,
            };
            setAdjustments(prev => ({
                ...prev,
                [activeAccountId]: [...(prev[activeAccountId] || []), adjustment],
            }));
            setNewAmount('');
            setNewCategory('');
            setNewDescription('');
            setShowSuggestions(false);
        }
    };

    const removeAdjustment = (id: string) => {
        setAdjustments(prev => ({
            ...prev,
            [activeAccountId]: (prev[activeAccountId] || []).filter(a => a.id !== id),
        }));
    };

    const handleSaveAdjustments = async () => {
        const today = new Date().toISOString().split('T')[0];
        const allAdjustments: Transaction[] = [];

        Object.entries(adjustments).forEach(([accountId, accts]) => {
            accts.forEach(adj => {
                allAdjustments.push({
                    id: crypto.randomUUID(),
                    date: today,
                    amount: adj.amount,
                    category: adj.category,
                    type: adj.type as 'income' | 'expense',
                    accountId: accountId,
                    description: adj.description,
                    isPending: false,
                });
            });
        });

        const stagedToConfirm = Object.values(stagedPending).flat();

        if (allAdjustments.length > 0 || stagedToConfirm.length > 0) {
            for (const tx of stagedToConfirm) {
                await rqUpdateTransaction({ id: tx.id, isPending: false });
            }
            for (const adj of allAdjustments) {
                await rqAddTransaction(adj);
            }
            toast.success('Ajustes guardados correctamente');
            navigate({ to: '/' } as any);
        }
    };

    const handleStagePending = (txs: Transaction[]) => {
        if (!activeAccountId) return;
        setStagedPending(prev => {
            const current = prev[activeAccountId] || [];
            const existingIds = new Set(current.map(t => t.id));
            const toAdd = txs.filter(t => !existingIds.has(t.id));
            return { ...prev, [activeAccountId]: [...current, ...toAdd] };
        });
    };

    const handleUnstagePending = (txId: string) => {
        if (!activeAccountId) return;
        setStagedPending(prev => ({
            ...prev,
            [activeAccountId]: (prev[activeAccountId] || []).filter(t => t.id !== txId),
        }));
    };

    const handleAddTemplateAdjustment = (tpl: HistoryTemplateSuggestion) => {
        if (!activeAccountId) return;
        const adjustment: Adjustment = {
            id: crypto.randomUUID(),
            type: tpl.type,
            amount: tpl.amount,
            category: tpl.category,
            description: tpl.description,
        };
        setAdjustments(prev => ({
            ...prev,
            [activeAccountId]: [...(prev[activeAccountId] || []), adjustment],
        }));
    };

    const totalAdjustments = (adjustments[activeAccountId] || []).reduce((sum, adj) => {
        return adj.type === 'income' ? sum + adj.amount : sum - adj.amount;
    }, 0);

    const activeStagedPending = stagedPending[activeAccountId] || [];
    const pendingConfirmImpact = activeStagedPending.reduce((sum, tx) => {
        return tx.type === 'income' ? sum + tx.amount : sum - tx.amount;
    }, 0);

    const adjustedBalance = currentBalance + totalAdjustments + pendingConfirmImpact;
    const realBalanceNum = parseAmount(realBalance);
    const difference = realBalanceNum - adjustedBalance;
    const hasDifference = Math.abs(difference) > 0.01;

    // Check if all accounts are balanced
    const allAccountBalances = accounts.map(account => {
        const adj = (adjustments[account.id] || []).reduce((s, a) => a.type === 'income' ? s + a.amount : s - a.amount, 0);
        const pend = (stagedPending[account.id] || []).reduce((s, t) => t.type === 'income' ? s + t.amount : s - t.amount, 0);
        const balance = calculateAccountBalance(account, transactions);
        const real = parseAmount(realBalances[account.id] || '0');
        return {
            accountId: account.id,
            isBalanced: realBalances[account.id] !== '' && Math.abs(real - (balance + adj + pend)) < 0.01,
            hasAdjustments: (adjustments[account.id] || []).length > 0 || (stagedPending[account.id] || []).length > 0,
        };
    });

    const hasAnyAdjustments =
        Object.values(adjustments).some(adj => adj.length > 0) ||
        Object.values(stagedPending).some(list => list.length > 0);
    const atLeastOneBalanced = allAccountBalances.some(ab => ab.isBalanced && ab.hasAdjustments);

    if (isAccLoading || isTxLoading || isCatLoading) {
        return <div className="p-8 text-center text-muted-foreground animate-pulse">Cargando datos...</div>;
    }

    return (
        <div className="w-full">
            <div className="w-full max-w-5xl mx-auto px-4 lg:px-12 py-4 sm:py-6">

                <div className="space-y-6 pb-20">
                    {/* Account tabs */}
                    <div className="flex gap-2 p-1 bg-muted rounded-xl flex-wrap">
                        {accounts.map(account => (
                            <Button
                                key={account.id}
                                variant={activeAccountId === account.id ? 'default' : 'ghost'}
                                className="flex-1 flex items-center gap-2 rounded-lg py-6 min-w-[120px]"
                                onClick={() => setActiveAccountId(account.id)}
                            >
                                <span>{account.name}</span>
                            </Button>
                        ))}
                    </div>

                    <Card>
                        <CardContent className="p-6 space-y-6">
                            {/* Current balances */}
                            <div className="grid grid-cols-2 gap-4">
                                <div className="p-4 bg-muted/50 rounded-xl border border-border">
                                    <p className="text-xs text-muted-foreground font-bold uppercase tracking-wider mb-1">Saldo App</p>
                                    <p className="text-xl font-bold">{formatCurrency(currentBalance)}</p>
                                </div>
                                <div className="p-4 bg-primary/5 rounded-xl border border-primary/10">
                                    <p className="text-xs text-primary font-bold uppercase tracking-wider mb-1">Saldo Ajustado</p>
                                    <p className="text-xl font-bold text-primary">{formatCurrency(adjustedBalance)}</p>
                                </div>
                            </div>

                            {/* Real balance input */}
                            <div className="space-y-3">
                                <Label htmlFor="realBalance" className="text-base font-semibold">
                                    ¿Cuál es tu saldo real en {currentAccount?.name}?
                                </Label>
                                <div className="relative">
                                    <Input
                                        id="realBalance"
                                        type="text"
                                        inputMode="decimal"
                                        value={realBalance}
                                        onChange={(e) => setRealBalances(prev => ({ ...prev, [activeAccountId]: e.target.value }))}
                                        placeholder="0.00"
                                        className="text-lg py-6 pr-10"
                                        onFocus={scrollOnFocus}
                                        enterKeyHint="done"
                                    />
                                    <span className="absolute right-4 top-1/2 -translate-y-1/2 text-muted-foreground font-bold text-lg">€</span>
                                </div>
                            </div>

                            {/* Difference indicator */}
                            {realBalance && (
                                <div className={`p-4 rounded-xl border-2 transition-all ${hasDifference
                                    ? 'bg-expense/5 border-expense/20'
                                    : 'bg-income/5 border-income/20'
                                    }`}>
                                    {hasDifference ? (
                                        <div className="flex items-center justify-between gap-3 flex-wrap">
                                            <div className="flex items-center gap-3">
                                                <div className={`p-2 rounded-full ${difference > 0 ? 'bg-income/10' : 'bg-expense/10'}`}>
                                                    {difference > 0 ? (
                                                        <TrendingUp className="w-6 h-6 text-income" />
                                                    ) : (
                                                        <TrendingDown className="w-6 h-6 text-expense" />
                                                    )}
                                                </div>
                                                <div>
                                                    <p className="text-sm font-medium">Hay una diferencia de {formatCurrency(Math.abs(difference))}</p>
                                                    <p className="text-xs text-muted-foreground">
                                                        {difference > 0 ? 'Debes añadir ingresos para cuadrar.' : 'Debes añadir gastos para cuadrar.'}
                                                    </p>
                                                </div>
                                            </div>
                                            <Button
                                                type="button"
                                                variant={showSmartReconcile ? "secondary" : "outline"}
                                                size="sm"
                                                onClick={() => setShowSmartReconcile((prev) => !prev)}
                                                className="h-9 rounded-xl text-xs font-bold gap-1.5 border-primary/30 text-primary hover:bg-primary/10 shrink-0"
                                            >
                                                <Sparkles className="w-3.5 h-3.5" />
                                                <span>{showSmartReconcile ? "Ocultar sugerencias" : "Conciliación inteligente"}</span>
                                            </Button>
                                        </div>
                                    ) : (
                                        <div className="flex items-center justify-between gap-3 flex-wrap">
                                            <div className="flex items-center gap-3">
                                                <div className="p-2 bg-income/10 rounded-full">
                                                    <CheckCircle className="w-6 h-6 text-income" />
                                                </div>
                                                <div>
                                                    <p className="text-sm font-bold text-income italic">¡Saldo perfectamente cuadrado!</p>
                                                    <p className="text-xs text-muted-foreground">No necesitas más ajustes para esta cuenta.</p>
                                                </div>
                                            </div>
                                            {activeStagedPending.length > 0 && (
                                                <Button
                                                    type="button"
                                                    variant="ghost"
                                                    size="sm"
                                                    onClick={() => setShowSmartReconcile((prev) => !prev)}
                                                    className="h-8 rounded-xl text-xs font-bold gap-1.5 text-muted-foreground shrink-0"
                                                >
                                                    <Sparkles className="w-3.5 h-3.5" />
                                                    <span>{showSmartReconcile ? "Ocultar sugerencias" : `Ver pendientes (${activeStagedPending.length})`}</span>
                                                </Button>
                                            )}
                                        </div>
                                    )}
                                </div>
                            )}
                        </CardContent>
                    </Card>

                    {/* On-demand Smart Reconcile Panel */}
                    {showSmartReconcile && activeAccountId && (
                        <SmartReconcilePanel
                            transactions={transactions}
                            accountId={activeAccountId}
                            realBalanceEntered={realBalance.trim() !== ''}
                            difference={difference}
                            hasDifference={hasDifference}
                            stagedPending={activeStagedPending}
                            onStagePending={handleStagePending}
                            onUnstagePending={handleUnstagePending}
                            onAddTemplateAdjustment={handleAddTemplateAdjustment}
                            onPrefillRemainingAmount={(amt) => setNewAmount(amt.toFixed(2))}
                        />
                    )}

                    {/* Add adjustments section */}
                    <Card>
                        <CardHeader>
                            <CardTitle className="text-lg">Añadir Ajustes</CardTitle>
                        </CardHeader>
                        <CardContent className="space-y-4">
                            <div className="grid gap-4 sm:grid-cols-2">
                                <div>
                                    <Label className="text-xs font-bold uppercase mb-1 block">Importe (€)</Label>
                                    <Input
                                        type="text"
                                        inputMode="decimal"
                                        value={newAmount}
                                        onChange={(e) => setNewAmount(e.target.value)}
                                        placeholder="0.00"
                                        onFocus={scrollOnFocus}
                                        enterKeyHint="next"
                                    />
                                </div>
                                <div className="relative">
                                    <Label className="text-xs font-bold uppercase mb-1 block">Categoría</Label>
                                    <Input
                                        type="text"
                                        value={newCategory}
                                        onChange={(e) => setNewCategory(e.target.value)}
                                        placeholder="Ej: Supermercado"
                                        autoComplete="off"
                                        onFocus={scrollOnFocus}
                                    />
                                    {suggestions.length > 0 && (
                                        <div className="flex flex-wrap gap-2 mt-2">
                                            {suggestions.slice(0, 5).map((suggestion, index) => (
                                                <button
                                                    key={index}
                                                    type="button"
                                                    onClick={() => withKeyboardClose(() => {
                                                        setNewCategory(suggestion);
                                                        setSuggestions([]);
                                                    })}
                                                    onPointerDown={() => withKeyboardClose(() => {
                                                        setNewCategory(suggestion);
                                                        setSuggestions([]);
                                                    })}
                                                    className="text-[10px] px-2 py-1 rounded-full bg-secondary text-secondary-foreground hover:bg-primary hover:text-primary-foreground transition-all border border-border font-medium"
                                                >
                                                    {suggestion}
                                                </button>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            </div>
                            <div>
                                <Label className="text-xs font-bold uppercase mb-1 block">Descripción (Opcional)</Label>
                                <Input
                                    type="text"
                                    value={newDescription}
                                    onChange={(e) => setNewDescription(e.target.value)}
                                    placeholder="Detalles del ajuste..."
                                    autoComplete="off"
                                    onFocus={scrollOnFocus}
                                />
                            </div>
                            <div className="flex gap-3">
                                <Button
                                    className="flex-1 bg-income hover:bg-income/90 gap-2"
                                    onClick={() => withKeyboardClose(() => addAdjustment('income'))}
                                    onPointerDown={() => withKeyboardClose(() => addAdjustment('income'))}
                                    disabled={!newAmount || parseAmount(newAmount) <= 0 || !newCategory.trim()}
                                >
                                    <Plus className="w-4 h-4" /> Ingreso
                                </Button>
                                <Button
                                    className="flex-1 bg-expense hover:bg-expense/90 gap-2"
                                    onClick={() => withKeyboardClose(() => addAdjustment('expense'))}
                                    onPointerDown={() => withKeyboardClose(() => addAdjustment('expense'))}
                                    disabled={!newAmount || parseAmount(newAmount) <= 0 || !newCategory.trim()}
                                >
                                    <Minus className="w-4 h-4" /> Gasto
                                </Button>
                            </div>

                            {/* List of adjustments */}
                            {(adjustments[activeAccountId] || []).length > 0 && (
                                <div className="space-y-2 mt-4">
                                    <p className="text-xs font-bold uppercase text-muted-foreground border-b pb-1">Ajustes Pendientes</p>
                                    {(adjustments[activeAccountId] || []).map((adj) => (
                                        <div key={adj.id} className="flex items-center justify-between p-3 rounded-lg bg-muted/30 border border-border group">
                                            <div className="flex items-center gap-3">
                                                <div className={`p-1.5 rounded-full ${adj.type === 'income' ? 'bg-income/10 text-income' : 'bg-expense/10 text-expense'}`}>
                                                    {adj.type === 'income' ? <Plus className="w-3 h-3" /> : <Minus className="w-3 h-3" />}
                                                </div>
                                                <div className="flex flex-col">
                                                    <span className="font-medium capitalize leading-tight">{adj.category}</span>
                                                    {adj.description && (
                                                        <span className="text-[10px] text-muted-foreground italic truncate max-w-[120px] sm:max-w-[200px]">
                                                            {adj.description}
                                                        </span>
                                                    )}
                                                </div>
                                            </div>
                                            <div className="flex items-center gap-3">
                                                <span className={`font-bold ${adj.type === 'income' ? 'text-income' : 'text-expense'}`}>
                                                    {adj.type === 'income' ? '+' : '-'}{formatCurrency(adj.amount)}
                                                </span>
                                                <Button
                                                    variant="ghost"
                                                    size="icon"
                                                    onClick={() => removeAdjustment(adj.id)}
                                                    className="h-8 w-8 text-muted-foreground hover:text-destructive transition-colors"
                                                >
                                                    <Trash2 className="w-4 h-4" />
                                                </Button>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </CardContent>
                    </Card>

                    {/* Action Buttons */}
                    <div className="fixed bottom-20 left-0 w-full p-4 bg-background/80 backdrop-blur-md border-t sm:relative sm:bottom-auto sm:border-t-0 sm:bg-transparent sm:p-0 flex gap-4 z-40">
                        <Button
                            variant="outline"
                            onClick={() => navigate({ to: '/' } as any)}
                            className="flex-1 sm:hidden py-6"
                        >
                            Cancelar
                        </Button>
                        <Button
                            className="flex-1 py-6 bg-primary text-primary-foreground font-bold shadow-lg disabled:opacity-50"
                            onClick={() => withKeyboardClose(() => handleSaveAdjustments())}
                            onPointerDown={() => withKeyboardClose(() => handleSaveAdjustments())}
                            disabled={!hasAnyAdjustments}
                        >
                            <Save className="w-5 h-5 mr-2" />
                            Guardar Cambios
                        </Button>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default ComparisonPage;

