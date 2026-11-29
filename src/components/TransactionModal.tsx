import React, { useState, useEffect, useRef } from "react";
import { DialogClose } from "@/components/ui/dialog";
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/ui/responsive-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Transaction,
  TransactionType,
  Account,
  Category,
} from "@/types/finance";
import {
  getCategorySuggestions,
  findSimilarCategory,
} from "@/lib/storage";
import {
  Calendar,
  DollarSign,
  Tag,
  Building2,
  Banknote,
  Clock,
  MessageSquare,
  ChevronDown,
  X,
  Plus,
  Check,
} from "lucide-react";
import { useScrollOnFocus } from "@/hooks/useScrollOnFocus";
import { withKeyboardClose, parseAmount } from "@/lib/utils";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { appToast as toast } from "@/lib/swal";
import { useAccounts } from "@/hooks/useAccounts";
import { useCategories } from "@/hooks/useCategories";
import { useTransactions } from "@/hooks/useTransactions";
import SplitTransactionModal from "./SplitTransactionModal";
import { SplitSquareHorizontal } from "lucide-react";
import { SmartTagInput } from "./SmartTagInput";
import { VoiceButton, VoiceTransactionResult } from "./VoiceButton";
import {
  computeTagStats,
  extractTransactionTags,
  formatTagDisplay,
  normalizeTagKey,
} from "@/lib/tags";

export interface FractionationData {
  isFractionated: boolean;
  installments: number;
  installmentAmount: number;
  firstInstallmentDate: string;
  setupFee: number;
  setupFeeDate: string;
}

interface TransactionModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (
    transaction: Omit<Transaction, "id">,
    copyToNextMonth?: boolean,
    fractionationData?: FractionationData
  ) => void;
  type: TransactionType;
  categories: (string | Category)[];
  editingTransaction?: Transaction | null;
  defaultAccountId?: string;
}

import { cn } from "@/lib/utils";

const TransactionModal = ({
  isOpen,
  onClose,
  onSave,
  type,
  categories,
  editingTransaction = null,
  defaultAccountId = "",
}: TransactionModalProps) => {
  const { accounts: hookAccounts, isLoading: isAccLoading } = useAccounts();
  const { addCategory: rqAddCategory } = useCategories();
  const scrollOnFocus = useScrollOnFocus();
  const [creatingMode, setCreatingMode] = useState<null | "group" | "category">(null);
  const [newItemName, setNewItemName] = useState("");
  const [newCategoryParentId, setNewCategoryParentId] = useState<string>("none");
  const [isCreatingCategory, setIsCreatingCategory] = useState(false);
  const [createdCategoriesLocal, setCreatedCategoriesLocal] = useState<Category[]>([]);
  const [date, setDate] = useState("");
  const [amount, setAmount] = useState("");
  const [selectedGroupId, setSelectedGroupId] = useState<string>("all");
  const [category, setCategory] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [description, setDescription] = useState("");
  const [accountId, setAccountId] = useState("");
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [isPending, setIsPending] = useState(false);
  const [copyToNextMonth, setCopyToNextMonth] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [step, setStep] = useState<"account" | "form">("account");
  const [showAllCategories, setShowAllCategories] = useState(false);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  
  // Split logic
  const [isSplitModalOpen, setIsSplitModalOpen] = useState(false);
  const {
    transactions: allTransactions,
    updateTransaction: rqUpdateTransaction,
    addTransaction: rqAddTransaction,
  } = useTransactions();
  const tagCatalog = React.useMemo(
    () => computeTagStats(allTransactions),
    [allTransactions]
  );
  const [isFractionated, setIsFractionated] = useState(false);
  const [installments, setInstallments] = useState("3");
  const [installmentAmount, setInstallmentAmount] = useState("");
  const [firstInstallmentDate, setFirstInstallmentDate] = useState("");
  const [setupFee, setSetupFee] = useState("");
  const [setupFeeDate, setSetupFeeDate] = useState("");
  const scrollContainerRef = React.useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container) return;

    const handleFocusIn = (e: FocusEvent) => {
      const target = e.target as HTMLElement;
      if (!target || !['INPUT', 'TEXTAREA'].includes(target.tagName)) return;

      const SUGGESTIONS_SPACE = 220;

      setTimeout(() => {
        const inputRect = target.getBoundingClientRect();
        const visibleHeight = window.visualViewport?.height ?? window.innerHeight;
        const inputBottomWithSpace = inputRect.bottom + SUGGESTIONS_SPACE;

        if (inputBottomWithSpace > visibleHeight) {
          const overflow = inputBottomWithSpace - visibleHeight;
          container.scrollBy({ top: overflow, behavior: 'smooth' });
        }
      }, 350);
    };

    container.addEventListener('focusin', handleFocusIn);
    return () => container.removeEventListener('focusin', handleFocusIn);
  }, []);

  useEffect(() => {
    if (isFractionated && !firstInstallmentDate && date) {
      const d = new Date(date);
      d.setMonth(d.getMonth() + 1);
      setFirstInstallmentDate(d.toISOString().split("T")[0]);
      if (!setupFeeDate) {
        setSetupFeeDate(date);
      }
    }
  }, [isFractionated, date, firstInstallmentDate, setupFeeDate]);

  useEffect(() => {
    if (isOpen) {
      // Use accounts from the hook
      if (!isAccLoading) {
        setAccounts(hookAccounts);
      }

      // Determine the absolute fallback account
      const firstAvailableAccount =
        hookAccounts.length > 0 ? hookAccounts[0].id : "";
      const contextualDefault = defaultAccountId || firstAvailableAccount;

      // Extract draft first to know if we skip account selection
      let draftAmount = "";
      let draftCategory = "";
      let draftDescription = "";
      let draftAccountId = "";
        
      const draft = sessionStorage.getItem(`transactionDraft_${type}`);
      if (draft) {
        try {
          const parsed = JSON.parse(draft);
          if (parsed.amount) draftAmount = parsed.amount;
          if (parsed.category) draftCategory = parsed.category;
          if (parsed.description) draftDescription = parsed.description;
          if (parsed.accountId) draftAccountId = parsed.accountId;
        } catch {
          // Ignorar borrador corrupto
        }
      }

      if (hookAccounts.length <= 1 || editingTransaction || draftAccountId) {
        setStep("form");
      } else {
        setStep("account");
      }

      const resolveGroupIdForCat = (catName: string) => {
        if (!catName) return "all";
        const objCats = categories.filter((c): c is Category => typeof c !== "string");
        const match = objCats.find(
          (c) => !c.isGroup && c.name.trim().toLowerCase() === catName.trim().toLowerCase()
        );
        return match?.parentId || "all";
      };

      setCreatingMode(null);
      setNewItemName("");
      setNewCategoryParentId("none");
      setCreatedCategoriesLocal([]);

      if (editingTransaction) {
        // Editing mode - populate with existing data
        setDate(editingTransaction.date);
        setAmount(editingTransaction.amount.toString());
        setCategory(editingTransaction.category);
        setSelectedGroupId(resolveGroupIdForCat(editingTransaction.category));
        const extractedTags = extractTransactionTags(editingTransaction);
        setTags(extractedTags);
        setDescription(extractedTags.length > 0 ? "" : (editingTransaction.description || ""));

        // Priority: 1. Transacc account, 2. Global Default
        setAccountId(editingTransaction.accountId || contextualDefault);

        setIsPending(editingTransaction.isPending || false);
        setCopyToNextMonth(false);
      } else {
        // New transaction - set today's date
        const today = new Date().toISOString().split("T")[0];
        setDate(today);
        
        setAmount(draftAmount);
        setCategory(draftCategory);
        setSelectedGroupId(resolveGroupIdForCat(draftCategory));
        setTags([]);
        setDescription(draftDescription);
        setAccountId(draftAccountId || contextualDefault);
        setIsPending(false);
        setCopyToNextMonth(false);
        setIsFractionated(false);
        setInstallments("3");
        setInstallmentAmount("");
        setFirstInstallmentDate("");
        setSetupFee("");
        setSetupFeeDate("");
      }
    }
  }, [isOpen, editingTransaction, defaultAccountId, type, hookAccounts, isAccLoading]);

  const mergedCategories = React.useMemo(() => {
    if (createdCategoriesLocal.length === 0) return categories;
    const existingIds = new Set(
      categories
        .filter((c): c is Category => typeof c !== "string")
        .map((c) => c.id)
    );
    const extras = createdCategoriesLocal.filter((c) => !existingIds.has(c.id));
    return extras.length > 0 ? [...categories, ...extras] : categories;
  }, [categories, createdCategoriesLocal]);

  const availableGroups = React.useMemo(() => {
    const objCats = mergedCategories.filter((c): c is Category => typeof c !== "string");
    return objCats
      .filter((c) => {
        if (!c.isGroup) return false;
        const k = c.kind || "expense";
        if (type === "expense") return k === "expense";
        return k === "income" || k === "financing";
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [mergedCategories, type]);

  const selectableCategories = React.useMemo(() => {
    const objCats = mergedCategories.filter((c): c is Category => typeof c !== "string");
    return mergedCategories.filter((c) => {
      if (typeof c === "string") return true;
      if (c.isGroup || c.isArchived) return false;
      if (c.kind) {
        if (type === "expense") return c.kind === "expense";
        return c.kind === "income" || c.kind === "financing";
      }
      if (c.parentId) {
        const parent = objCats.find((p) => p.id === c.parentId);
        if (parent?.kind) {
          if (type === "expense") return parent.kind === "expense";
          return parent.kind === "income" || parent.kind === "financing";
        }
      }
      return true;
    });
  }, [mergedCategories, type]);

  const filteredSubcategoryNames = React.useMemo(() => {
    const list = selectableCategories
      .filter((c) => {
        if (selectedGroupId === "all") return true;
        if (typeof c === "string") return false;
        return c.parentId === selectedGroupId;
      })
      .map((c) => (typeof c === "string" ? c : c.name))
      .sort((a, b) => a.localeCompare(b));

    // Si estamos editando o acabamos de crear una categoría fuera del filtro actual, conservarla visible
    if (
      category &&
      !list.some((n) => n.trim().toLowerCase() === category.trim().toLowerCase())
    ) {
      return [category, ...list];
    }
    return list;
  }, [selectableCategories, selectedGroupId, category]);

  const openInlineCreator = (mode: "group" | "category") => {
    setCreatingMode(mode);
    setNewItemName("");
    if (mode === "category") {
      setNewCategoryParentId(selectedGroupId !== "all" ? selectedGroupId : "none");
    }
  };

  const handleSaveInlineCategory = async () => {
    const trimmed = newItemName.trim();
    if (!trimmed || isCreatingCategory || !creatingMode) return;

    const norm = trimmed.toLowerCase();
    const objCats = mergedCategories.filter((c): c is Category => typeof c !== "string");

    if (creatingMode === "group") {
      const existingGroup = objCats.find(
        (c) => c.isGroup && c.name.trim().toLowerCase() === norm
      );
      if (existingGroup) {
        setSelectedGroupId(existingGroup.id);
        setCreatingMode("category");
        setNewItemName("");
        setNewCategoryParentId(existingGroup.id);
        toast.info(`El grupo "${existingGroup.name}" ya existe. Seleccionado.`);
        return;
      }

      setIsCreatingCategory(true);
      try {
        const created = await rqAddCategory({
          name: trimmed,
          isGroup: true,
          kind: type === "expense" ? "expense" : "income",
          nature: type === "expense" ? "discretionary" : null,
        });
        setCreatedCategoriesLocal((prev) => [...prev, created]);
        setSelectedGroupId(created.id);
        setNewItemName("");
        setNewCategoryParentId(created.id);
        setCreatingMode("category");
        toast.success(`Grupo "${created.name}" creado. Ahora puedes crear su subcategoría.`);
      } catch (err: any) {
        toast.error(err?.message || "No se pudo crear el grupo.");
      } finally {
        setIsCreatingCategory(false);
      }
      return;
    }

    // Creating subcategory / category
    const existingCat = objCats.find(
      (c) => !c.isGroup && c.name.trim().toLowerCase() === norm
    );
    if (existingCat) {
      setCategory(existingCat.name);
      if (existingCat.parentId) {
        setSelectedGroupId(existingCat.parentId);
      }
      setCreatingMode(null);
      setNewItemName("");
      toast.info(`La categoría "${existingCat.name}" ya existe. Seleccionada.`);
      return;
    }

    const parentGroup =
      newCategoryParentId !== "none"
        ? objCats.find((c) => c.id === newCategoryParentId)
        : undefined;

    setIsCreatingCategory(true);
    try {
      const created = await rqAddCategory({
        name: trimmed,
        isGroup: false,
        parentId: parentGroup ? parentGroup.id : null,
        kind: parentGroup?.kind ?? (type === "expense" ? "expense" : "income"),
        nature:
          type === "expense"
            ? (parentGroup?.nature ?? "discretionary")
            : null,
      });
      setCreatedCategoriesLocal((prev) => [...prev, created]);
      setCategory(created.name);
      if (parentGroup) {
        setSelectedGroupId(parentGroup.id);
      } else {
        setSelectedGroupId("all");
      }
      setCreatingMode(null);
      setNewItemName("");
      toast.success(`Categoría "${created.name}" creada y seleccionada.`);
    } catch (err: any) {
      toast.error(err?.message || "No se pudo crear la categoría.");
    } finally {
      setIsCreatingCategory(false);
    }
  };

  useEffect(() => {
    const timeoutId = setTimeout(() => {
      if (category) {
        const filtered = getCategorySuggestions(category, selectableCategories);
        setSuggestions(filtered);
        setShowSuggestions(filtered.length > 0 && category.length > 0);
      } else {
        setSuggestions([]);
        setShowSuggestions(false);
      }
    }, 250);
    return () => clearTimeout(timeoutId);
  }, [category, selectableCategories]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    if (isSubmitting) return;

    if (!accountId) {
      toast.error("Por favor, selecciona una cuenta antes de guardar.");
      return;
    }

    if (!date || !amount || !category) {
      return;
    }

    const amountNum = parseAmount(amount);
    if (isNaN(amountNum) || amountNum <= 0) {
      return;
    }

    let fractionData: FractionationData | undefined = undefined;
    if (isFractionated && type === "expense") {
      const instNum = parseInt(installments, 10);
      const instAmountNum = parseAmount(installmentAmount);
      const feeNum = parseAmount(setupFee || "0");
      if (isNaN(instNum) || instNum < 2 || isNaN(instAmountNum) || instAmountNum <= 0 || !firstInstallmentDate) {
        toast.error("Por favor, revisa los datos del fraccionamiento.");
        setIsSubmitting(false);
        return;
      }
      fractionData = {
        isFractionated: true,
        installments: instNum,
        installmentAmount: instAmountNum,
        firstInstallmentDate,
        setupFee: isNaN(feeNum) ? 0 : feeNum,
        setupFeeDate: setupFeeDate || date
      };
    }

    setIsSubmitting(true);

    // Check for similar category and use existing one if found
    const existingCategory =
      findSimilarCategory(category, categories) || category;

    // Commit any pending text in the tag input as a tag too
    const finalTagsMap = new Map<string, string>();
    for (const t of tags) {
      const clean = formatTagDisplay(t);
      const norm = normalizeTagKey(clean);
      if (norm && !finalTagsMap.has(norm)) finalTagsMap.set(norm, clean);
    }
    if (description.trim()) {
      for (const part of description.split(",")) {
        const clean = formatTagDisplay(part);
        const norm = normalizeTagKey(clean);
        if (norm && !finalTagsMap.has(norm)) finalTagsMap.set(norm, clean);
      }
    }
    const finalTags = Array.from(finalTagsMap.values());
    const finalDescription = finalTags.join(", ");

    onSave(
      {
        date,
        amount: amountNum,
        category: existingCategory,
        type,
        accountId,
        isPending,
        tags: finalTags,
        description: finalDescription,
      },
      copyToNextMonth,
      fractionData
    );

    // Clear draft
    sessionStorage.removeItem(`transactionDraft_${type}`);

    // Reset form only if not editing
    if (!editingTransaction) {
      setDate(new Date().toISOString().split("T")[0]);
      setAmount("");
      setSelectedGroupId("all");
      setCategory("");
      setTags([]);
      setDescription("");
      // No reseteamos setAccountId para que recuerde la última cuenta seleccionada
      setIsPending(false);
      setCopyToNextMonth(false);
      setIsFractionated(false);
      setInstallmentAmount("");
      setInstallments("3");
      setFirstInstallmentDate("");
      setSetupFee("");
      setSetupFeeDate("");
      setShowAllCategories(false);
    }
    setSuggestions([]);
    setShowSuggestions(false);

    setTimeout(() => setIsSubmitting(false), 300);
  };

  const handleClose = () => {
    sessionStorage.removeItem(`transactionDraft_${type}`);
    onClose();
  };

  const selectSuggestion = (suggestion: string) => {
    setCategory(suggestion);
    setShowSuggestions(false);
  };

  const handleCategoryBlur = () => {
    // Small delay to allow click on suggestion to register
    setTimeout(() => setShowSuggestions(false), 150);
  };

  const handleConfirmSplit = async (splits: Array<{ amount: number; category: string; description: string }>) => {
    if (!editingTransaction) return;
    
    const baseAmount = editingTransaction.amount - splits.reduce((sum, s) => sum + s.amount, 0);
    
    // 1. Actualizar el importe de la transacción original
    await rqUpdateTransaction({
      ...editingTransaction,
      amount: baseAmount
    });
    
    // 2. Crear las nuevas sub-transacciones divididas
    for (const split of splits) {
      await rqAddTransaction({
        date: editingTransaction.date,
        accountId: editingTransaction.accountId,
        type: editingTransaction.type,
        isPending: editingTransaction.isPending,
        amount: split.amount,
        category: split.category,
        description: split.description
      });
    }
    
    toast.success("Gasto dividido correctamente");
    handleClose(); // Cerramos el modal principal
  };

  const handleVoiceFill = (result: VoiceTransactionResult) => {
    if (result.accountId) {
      setAccountId(result.accountId);
    }
    if (result.amount > 0) {
      setAmount(result.amount.toString());
    }
    if (result.category) {
      setCategory(result.category);
      const objCats = mergedCategories.filter((c): c is Category => typeof c !== "string");
      const matched = objCats.find(
        (c) => !c.isGroup && c.name.trim().toLowerCase() === result.category.trim().toLowerCase()
      );
      if (matched?.parentId && availableGroups.some((g) => g.id === matched.parentId)) {
        setSelectedGroupId(matched.parentId);
      } else {
        setSelectedGroupId("all");
      }
    }
    if (result.description) {
      setDescription(result.description);
    }
    setStep("form");
    toast.success(`Voz: "${result.rawTranscript}"`);
  };

  const title = editingTransaction
    ? type === "expense"
      ? "Editar Gasto"
      : "Editar Ingreso"
    : type === "expense"
      ? "Agregar Gasto"
      : "Agregar Ingreso";
  const buttonClass =
    type === "expense"
      ? "bg-expense hover:bg-expense/90"
      : "bg-income hover:bg-income/90";

  return (
    <ResponsiveDialog open={isOpen} onOpenChange={handleClose}>
      <ResponsiveDialogContent hideCloseButton={true} className="sm:max-w-[800px] w-full">
        {step === "account" ? (
          <div className="py-4 sm:py-6 space-y-6">
            <div className="flex items-center justify-between gap-3">
              <div className="w-[74px] hidden sm:block" aria-hidden="true" />
              <p className="text-center text-muted-foreground text-base sm:text-lg font-medium flex-1">
                ¿En qué cuenta quieres registrar este{" "}
                {type === "expense" ? "gasto" : "ingreso"}?
              </p>
              <VoiceButton
                accounts={accounts}
                categories={selectableCategories}
                transactionType={type}
                onResult={handleVoiceFill}
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              {accounts.map((acc) => (
                <button
                  key={acc.id}
                  type="button"
                  onClick={() => {
                    setAccountId(acc.id);
                    setStep("form");
                  }}
                  className={cn(
                    "p-6 rounded-2xl border-2 flex flex-col items-center gap-3 transition-all active:scale-95 bg-card shadow-sm",
                    accountId === acc.id
                      ? "border-primary bg-primary/5"
                      : "border-border hover:border-primary/30",
                  )}
                >
                  {acc.logo ? (
                    <img
                      src={acc.logo}
                      alt={acc.name}
                      className="w-10 h-10 object-contain drop-shadow-sm rounded-sm"
                    />
                  ) : (
                    <Building2
                      className={cn(
                        "w-10 h-10",
                        accountId === acc.id
                          ? "text-primary"
                          : "text-muted-foreground",
                      )}
                    />
                  )}
                  <span className="font-bold text-lg">{acc.name}</span>
                </button>
              ))}
            </div>
            {editingTransaction && (
              <Button
                type="button"
                variant="outline"
                className="w-full mt-4 h-12"
                onClick={() => setStep("form")}
              >
                Continuar con cuenta actual
              </Button>
            )}
          </div>
        ) : (
          <form
            onSubmit={handleSubmit}
            className="flex flex-col gap-6"
          >
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-2xl font-bold">{title}</h2>
              {!editingTransaction && (
                <VoiceButton
                  accounts={accounts}
                  categories={selectableCategories}
                  transactionType={type}
                  onResult={handleVoiceFill}
                />
              )}
            </div>

            {accounts.length > 1 && (
              <div className="flex justify-between items-center bg-muted/30 px-4 py-3 rounded-xl border border-border/50 mx-1">
                  <div className="flex items-center gap-2">
                    {accounts.find((a) => a.id === accountId)?.logo ? (
                      <img
                        src={accounts.find((a) => a.id === accountId)?.logo}
                        alt="Logo"
                        className="w-5 h-5 object-contain rounded-sm"
                      />
                    ) : (
                      <Building2 className="w-4 h-4 text-muted-foreground" />
                    )}
                    <span className="text-sm font-medium text-muted-foreground">
                      Cuenta:{" "}
                      <span className="font-bold text-foreground">
                        {accounts.find((a) => a.id === accountId)?.name}
                      </span>
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setStep("account")}
                    className="text-xs font-bold text-primary hover:underline px-2 py-1 rounded-md bg-primary/10"
                  >
                    Cambiar
                  </button>
                </div>
              )}
              <div className="flex flex-col sm:grid sm:grid-cols-2 sm:gap-8 space-y-5 sm:space-y-0">
                {/* Columna Izquierda */}
                <div className="space-y-5">
                  <div className="space-y-2">
                    <Label
                      htmlFor="amount"
                      className="flex items-center justify-between text-lg font-bold"
                    >
                      <span className="flex items-center gap-2">
                        <DollarSign className="w-5 h-5 text-primary" />
                        Importe
                      </span>
                      {editingTransaction && (
                        <button
                          type="button"
                          onClick={() => setIsSplitModalOpen(true)}
                          className="text-sm font-medium text-primary hover:underline flex items-center gap-1 bg-primary/10 px-2 py-1 rounded-md transition-all active:scale-95"
                        >
                          <SplitSquareHorizontal className="w-4 h-4" />
                          Dividir gasto
                        </button>
                      )}
                    </Label>
                    <Input
                      id="amount"
                      type="text"
                      inputMode="decimal"
                      value={amount}
                      onChange={(e) => setAmount(e.target.value)}
                      placeholder="0.00"
                      required
                      className="w-full text-2xl h-14"
                      onFocus={scrollOnFocus}
                      enterKeyHint="next"
                    />
                  </div>

                  <div className="space-y-3">
                    {availableGroups.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <Label htmlFor="categoryGroup" className="flex items-center gap-2">
                            <Tag className="w-4 h-4" />
                            Grupo (filtro rápido)
                          </Label>
                          <button
                            type="button"
                            onClick={() => openInlineCreator("group")}
                            className="inline-flex items-center gap-1 text-[11px] font-bold text-primary hover:underline px-2 py-0.5 rounded-md bg-primary/10 transition-colors cursor-pointer"
                          >
                            <Plus className="w-3 h-3" />
                            Nuevo grupo
                          </button>
                        </div>
                        <Select
                          value={selectedGroupId}
                          onValueChange={(val) => {
                            setSelectedGroupId(val);
                            if (val === "all") return;
                            const childrenInGroup = selectableCategories
                              .filter((c): c is Category => typeof c !== "string" && c.parentId === val)
                              .map((c) => c.name);
                            if (childrenInGroup.length === 1) {
                              setCategory(childrenInGroup[0]);
                            } else if (
                              category &&
                              !childrenInGroup.some(
                                (n) => n.trim().toLowerCase() === category.trim().toLowerCase()
                              )
                            ) {
                              setCategory("");
                            }
                          }}
                        >
                          <SelectTrigger id="categoryGroup" className="w-full h-12 rounded-xl">
                            <SelectValue placeholder="Todos los grupos" />
                          </SelectTrigger>
                          <SelectContent className="max-h-64">
                            <SelectItem value="all" className="font-semibold">
                              Todos los grupos
                            </SelectItem>
                            {availableGroups.map((g) => (
                              <SelectItem key={g.id} value={g.id}>
                                {g.name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    )}

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <Label htmlFor="categorySelect" className="flex items-center gap-2">
                          <Tag className="w-4 h-4" />
                          {availableGroups.length > 0 ? "Subcategoría" : "Categoría"}
                        </Label>
                        <div className="flex items-center gap-1.5">
                          {availableGroups.length === 0 && (
                            <button
                              type="button"
                              onClick={() => openInlineCreator("group")}
                              className="inline-flex items-center gap-1 text-[11px] font-bold text-muted-foreground hover:text-primary px-2 py-0.5 rounded-md bg-muted transition-colors cursor-pointer"
                            >
                              <Plus className="w-3 h-3" />
                              Grupo
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openInlineCreator("category")}
                            className="inline-flex items-center gap-1 text-[11px] font-bold text-primary hover:underline px-2 py-0.5 rounded-md bg-primary/10 transition-colors cursor-pointer"
                          >
                            <Plus className="w-3 h-3" />
                            Nueva
                          </button>
                        </div>
                      </div>
                      <Select
                        value={category}
                        onValueChange={(val) => {
                          setCategory(val);
                          const objCats = mergedCategories.filter((c): c is Category => typeof c !== "string");
                          const matched = objCats.find(
                            (c) => !c.isGroup && c.name.trim().toLowerCase() === val.trim().toLowerCase()
                          );
                          if (matched?.parentId && availableGroups.some((g) => g.id === matched.parentId)) {
                            setSelectedGroupId(matched.parentId);
                          }
                        }}
                      >
                        <SelectTrigger id="categorySelect" className="w-full h-12 rounded-xl">
                          <SelectValue placeholder="Selecciona una subcategoría..." />
                        </SelectTrigger>
                        <SelectContent className="max-h-64">
                          {filteredSubcategoryNames.map((catName) => (
                            <SelectItem key={catName} value={catName}>
                              {catName}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    {creatingMode && (
                      <div className="p-3 rounded-xl border border-primary/30 bg-primary/5 space-y-2.5 animate-in fade-in zoom-in-95 duration-150">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-primary">
                            {creatingMode === "group"
                              ? "Crear nuevo grupo"
                              : availableGroups.length > 0
                                ? "Crear nueva subcategoría"
                                : "Crear nueva categoría"}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setCreatingMode(null);
                              setNewItemName("");
                            }}
                            className="text-muted-foreground hover:text-foreground p-0.5 rounded cursor-pointer"
                            aria-label="Cerrar"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        {creatingMode === "category" && availableGroups.length > 0 && (
                          <Select
                            value={newCategoryParentId}
                            onValueChange={setNewCategoryParentId}
                          >
                            <SelectTrigger className="w-full h-9 rounded-lg text-xs bg-background">
                              <SelectValue placeholder="Grupo padre (opcional)" />
                            </SelectTrigger>
                            <SelectContent className="max-h-56">
                              <SelectItem value="none">Sin grupo</SelectItem>
                              {availableGroups.map((g) => (
                                <SelectItem key={g.id} value={g.id}>
                                  {g.name}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        )}

                        <div className="flex items-center gap-2">
                          <Input
                            type="text"
                            value={newItemName}
                            onChange={(e) => setNewItemName(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                handleSaveInlineCategory();
                              } else if (e.key === "Escape") {
                                e.preventDefault();
                                setCreatingMode(null);
                                setNewItemName("");
                              }
                            }}
                            placeholder={
                              creatingMode === "group"
                                ? "Ej: Mascotas, Formación..."
                                : "Ej: Óptica, Veterinario..."
                            }
                            className="h-9 text-sm bg-background flex-1"
                            autoFocus
                            onFocus={scrollOnFocus}
                          />
                          <Button
                            type="button"
                            size="sm"
                            disabled={!newItemName.trim() || isCreatingCategory}
                            onClick={handleSaveInlineCategory}
                            className="h-9 px-3 rounded-lg gap-1 font-bold shrink-0"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>{isCreatingCategory ? "..." : "Crear"}</span>
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="date" className="flex items-center gap-2">
                      <Calendar className="w-4 h-4" />
                      Fecha
                    </Label>
                    <Input
                      id="date"
                      type="date"
                      value={date}
                      onChange={(e) => setDate(e.target.value)}
                      required
                      className="w-full h-12"
                      onFocus={scrollOnFocus}
                    />
                  </div>
                </div>

                {/* Columna Derecha */}
                <div className="space-y-5 flex flex-col">
                  <div className="space-y-2 flex-1 flex flex-col">
                    <Label
                      htmlFor="description"
                      className="flex items-center gap-2"
                    >
                      <MessageSquare className="w-4 h-4" />
                      Etiquetas / Detalle (Opcional)
                    </Label>
                    <SmartTagInput
                      tags={tags}
                      inputValue={description}
                      onTagsChange={setTags}
                      onInputValueChange={setDescription}
                      catalog={tagCatalog}
                      placeholder="Ej: Almuerzo, Almuerzo trabajo, Viaje..."
                      onFocus={scrollOnFocus}
                    />
                    <p className="text-[11px] text-muted-foreground">
                      Empieza a escribir para reutilizar una etiqueta parecida o crear una nueva. Pulsa Enter o coma para añadir varias.
                    </p>
                  </div>

                  <div className="space-y-4 pt-4 border-t border-border/30 mt-auto">
                    {/* Only show Fraccionar for expenses */}
                    {type === "expense" && (
                      <div className="flex flex-col gap-3 pb-3 border-b border-border/20">
                        <div className="flex items-center justify-between">
                          <div className="space-y-0.5">
                            <Label className="flex items-center gap-2">
                              <DollarSign className="w-4 h-4 text-primary" />
                              Fraccionar este pago
                            </Label>
                            <p className="text-xs text-muted-foreground">
                              Divide el gasto en varias cuotas
                            </p>
                          </div>
                          <Switch
                            checked={isFractionated}
                            onCheckedChange={setIsFractionated}
                          />
                        </div>
                        
                        {isFractionated && (
                          <div className="grid grid-cols-2 gap-3 p-3 bg-muted/20 rounded-xl border border-border/50 animate-in fade-in zoom-in-95 duration-200">
                            <div className="space-y-2">
                              <Label className="text-xs">Nº Cuotas</Label>
                              <Input
                                type="text"
                                inputMode="numeric"
                                pattern="[0-9]*"
                                value={installments}
                                onChange={(e) => setInstallments(e.target.value)}
                                className="h-10"
                                required={isFractionated}
                                enterKeyHint="next"
                              />
                            </div>
                            <div className="space-y-2">
                              <Label className="text-xs">Importe/Cuota real</Label>
                              <Input
                                type="text"
                                inputMode="decimal"
                                value={installmentAmount}
                                onChange={(e) => setInstallmentAmount(e.target.value)}
                                className="h-10"
                                placeholder="Ej: 148.00"
                                required={isFractionated}
                                onFocus={scrollOnFocus}
                                enterKeyHint="next"
                              />
                            </div>
                            <div className="space-y-2">
                              <Label className="text-xs">Comisión apertura</Label>
                              <Input
                                type="text"
                                inputMode="decimal"
                                value={setupFee}
                                onChange={(e) => setSetupFee(e.target.value)}
                                className="h-10"
                                placeholder="Ej: 5.00"
                                onFocus={scrollOnFocus}
                                enterKeyHint="done"
                              />
                            </div>
                            <div className="space-y-2">
                              <Label className="text-xs">Fecha 1ª Cuota</Label>
                              <Input
                                type="date"
                                value={firstInstallmentDate}
                                onChange={(e) => setFirstInstallmentDate(e.target.value)}
                                className="h-10"
                                required={isFractionated}
                              />
                            </div>
                            {parseAmount(setupFee) > 0 && (
                              <div className="space-y-2 col-span-2">
                                <Label className="text-xs">Fecha cobro comisión apertura</Label>
                                <Input
                                  type="date"
                                  value={setupFeeDate}
                                  onChange={(e) => setSetupFeeDate(e.target.value)}
                                  className="h-10"
                                  required={parseAmount(setupFee) > 0}
                                  onFocus={scrollOnFocus}
                                />
                              </div>
                            )}
                            {installments && installmentAmount && amount && (
                              <div className="col-span-2 mt-1 text-xs font-medium px-1">
                                {(() => {
                                  const feeValue = parseAmount(setupFee || "0");
                                  const totalReal = parseInt(installments) * parseAmount(installmentAmount) + feeValue;
                                  const original = parseAmount(amount);
                                  if (!isNaN(totalReal) && !isNaN(original)) {
                                    return (
                                      <p className="text-muted-foreground">
                                        Total a pagar: <strong>{totalReal.toFixed(2)}€</strong> 
                                      </p>
                                    );
                                  }
                                  return null;
                                })()}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    <div className="flex items-center justify-between">
                      <div className="space-y-0.5">
                        <Label className="flex items-center gap-2">
                          <Clock className="w-4 h-4 text-primary" />
                          {type === "expense" ? "Gasto Pendiente (Futuro)" : "Ingreso Pendiente (Futuro)"}
                        </Label>
                        <p className="text-xs text-muted-foreground">
                          {type === "expense"
                            ? "Márcalo si es un pago futuro que aún no se ha cobrado"
                            : "Márcalo si es un ingreso previsto que aún no has recibido"}
                        </p>
                      </div>
                      <Switch
                        checked={isPending}
                        onCheckedChange={setIsPending}
                      />
                    </div>
                  </div>
                </div>
              </div>

            <div className="sticky bottom-[-1.5rem] z-20 -mb-6 -mx-6 px-6 pb-6 pt-4 bg-background border-t border-border/30 flex gap-3 mt-4">
              <Button
                type="button"
                variant="outline"
                onClick={handleClose}
                className="flex-1 h-14 text-base font-bold"
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                disabled={isSubmitting}
                className={`flex-1 h-14 text-base font-bold text-white shadow-lg ${buttonClass}`}
              >
                {isSubmitting ? "Guardando..." : "Guardar"}
              </Button>
            </div>
          </form>
        )}
      </ResponsiveDialogContent>

      <SplitTransactionModal
        isOpen={isSplitModalOpen}
        onClose={() => setIsSplitModalOpen(false)}
        originalTransaction={editingTransaction}
        categories={categories}
        onConfirmSplit={handleConfirmSplit}
      />
    </ResponsiveDialog>
  );
};

export default TransactionModal;
