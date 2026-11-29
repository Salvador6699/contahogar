import { useState, useEffect, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { Mic, MicOff } from 'lucide-react';
import { appToast as toast } from '@/lib/swal';
import { cn } from '@/lib/utils';
import { Account, Category } from '@/types/finance';
import { findSimilarCategory } from '@/lib/storage';

export interface VoiceTransactionResult {
  accountId: string;
  amount: number;
  category: string;
  description: string;
  rawTranscript: string;
}

interface VoiceButtonProps {
  accounts: Account[];
  categories: (string | Category)[];
  transactionType: 'expense' | 'income';
  onResult: (result: VoiceTransactionResult) => void;
  className?: string;
}

declare global {
  interface Window {
    SpeechRecognition: any;
    webkitSpeechRecognition: any;
  }
}

const NUMBER_WORDS: Record<string, string> = {
  un: '1', uno: '1', una: '1', dos: '2', tres: '3', cuatro: '4', cinco: '5',
  seis: '6', siete: '7', ocho: '8', nueve: '9', diez: '10', once: '11',
  doce: '12', trece: '13', catorce: '14', quince: '15', veinte: '20',
  treinta: '30', cuarenta: '40', cincuenta: '50', sesenta: '60',
  setenta: '70', ochenta: '80', noventa: '90', cien: '100',
  doscientos: '200', trescientos: '300', quinientos: '500', mil: '1000',
};

const stripAccents = (value: string) =>
  value.normalize('NFD').replace(/[\u0300-\u036f]/g, '');

const escapeRegex = (value: string) =>
  value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function parseVoiceTransaction(
  text: string,
  accounts: Account[],
  categories: (string | Category)[]
): VoiceTransactionResult {
  let amount = 0;
  let accountId = '';
  let matchedCategory = '';

  let working = stripAccents(text.toLowerCase());
  const textNoSpaces = working.replace(/\s+/g, '');

  // 1. Match account (longest name first to avoid partial collisions)
  const sortedAccounts = [...accounts].sort((a, b) => b.name.length - a.name.length);
  for (const acc of sortedAccounts) {
    const accNorm = stripAccents(acc.name.toLowerCase()).trim();
    const accNoSpaces = accNorm.replace(/\s+/g, '');
    if (!accNoSpaces) continue;
    if (textNoSpaces.includes(accNoSpaces)) {
      accountId = acc.id;
      const withSpaces = new RegExp(`\\b${escapeRegex(accNorm)}\\b`, 'gi');
      const withoutSpaces = new RegExp(`\\b${escapeRegex(accNoSpaces)}\\b`, 'gi');
      // Also handle spaced variants like "la caixa" for "LaCaixa"
      const looseSpaces = new RegExp(
        accNoSpaces.split('').map(escapeRegex).join('\\s*'),
        'gi'
      );
      working = working
        .replace(withSpaces, ' ')
        .replace(withoutSpaces, ' ')
        .replace(looseSpaces, ' ');
      break;
    }
  }

  // 2. Convert number words & extract amount
  Object.entries(NUMBER_WORDS).forEach(([word, digit]) => {
    const regex = new RegExp(`\\b${word}\\b`, 'g');
    working = working.replace(regex, digit);
  });

  working = working.replace(/\b(euros?|€|dolares|centimos?)\b/gi, ' ');
  working = working.replace(/(\d+)\s*(?:con|coma|y)\s*(\d+)/gi, '$1.$2');
  working = working.replace(/,/g, '.');

  const amountMatch = working.match(/(\d+(?:\.\d+)?)/);
  if (amountMatch) {
    amount = parseFloat(amountMatch[1]);
    working = working.replace(amountMatch[0], ' ');
  }

  // 3. Clean filler words
  working = working
    .replace(
      /\b(gasto|gastos|gastado|pago|pagos|pagado|comprado|compra|compras|ingreso|ingresos|ingresado|cobro|cobrado|pavos|en|para|de|del|por|con|el|la|los|las|un|una|cuenta)\b/gi,
      ' '
    )
    .replace(/\s+/g, ' ')
    .trim();

  // 4. Match category (exact / substring longest first, then fuzzy fallback)
  const catNames = categories
    .map((c) => (typeof c === 'string' ? c : c.name))
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);

  if (working) {
    for (const catName of catNames) {
      const catNorm = stripAccents(catName.toLowerCase()).trim();
      if (!catNorm) continue;
      const catRegex = new RegExp(`\\b${escapeRegex(catNorm)}\\b`, 'i');
      if (catRegex.test(working)) {
        matchedCategory = catName;
        working = working.replace(catRegex, ' ').replace(/\s+/g, ' ').trim();
        break;
      }
    }

    if (!matchedCategory) {
      const fuzzy = findSimilarCategory(working, categories);
      if (fuzzy) {
        matchedCategory = fuzzy;
        const fuzzyNorm = stripAccents(fuzzy.toLowerCase()).trim();
        if (fuzzyNorm === working) {
          working = '';
        }
      }
    }
  }

  const description = working
    ? working.charAt(0).toUpperCase() + working.slice(1)
    : '';

  return {
    accountId,
    amount,
    category: matchedCategory,
    description,
    rawTranscript: text.trim(),
  };
}

export function VoiceButton({
  accounts = [],
  categories = [],
  transactionType,
  onResult,
  className,
}: VoiceButtonProps) {
  const [isListening, setIsListening] = useState(false);
  const [isSupported, setIsSupported] = useState(true);
  const [liveTranscript, setLiveTranscript] = useState('');

  const recognitionRef = useRef<any>(null);
  const accountsRef = useRef(accounts);
  const categoriesRef = useRef(categories);
  const onResultRef = useRef(onResult);
  accountsRef.current = accounts;
  categoriesRef.current = categories;
  onResultRef.current = onResult;

  useEffect(() => {
    const SpeechRecognition =
      window.SpeechRecognition || window.webkitSpeechRecognition;

    if (!SpeechRecognition) {
      setIsSupported(false);
      return;
    }

    const recognition = new SpeechRecognition();
    recognition.lang = 'es-ES';
    recognition.continuous = false;
    recognition.interimResults = true;

    recognition.onstart = () => {
      setIsListening(true);
      setLiveTranscript('');
    };

    recognition.onresult = (event: any) => {
      let interim = '';
      let finalText = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        if (res.isFinal) {
          finalText += res[0].transcript;
        } else {
          interim += res[0].transcript;
        }
      }

      if (interim) {
        setLiveTranscript(interim.trim());
      }

      if (finalText.trim()) {
        const parsed = parseVoiceTransaction(
          finalText.trim(),
          accountsRef.current,
          categoriesRef.current
        );
        onResultRef.current(parsed);
        setLiveTranscript('');
      }
    };

    recognition.onerror = (event: any) => {
      setIsListening(false);
      setLiveTranscript('');
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        if (!window.isSecureContext) {
          toast.error('El micrófono requiere HTTPS o localhost (no funciona por IP HTTP).');
        } else {
          toast.error('Micrófono bloqueado. Actívalo en el icono junto a la URL del navegador.');
        }
      } else if (event.error === 'audio-capture') {
        toast.error('No se detectó ningún micrófono disponible.');
      } else if (event.error === 'no-speech') {
        toast.info('No se detectó voz. Inténtalo de nuevo.');
      } else if (event.error !== 'aborted') {
        toast.error('Error al escuchar. Inténtalo de nuevo.');
      }
    };

    recognition.onend = () => {
      setIsListening(false);
      setLiveTranscript('');
    };

    recognitionRef.current = recognition;

    return () => {
      try {
        recognitionRef.current?.abort();
      } catch {
        // ignore cleanup error
      }
    };
  }, []);

  const toggleListening = () => {
    if (!isSupported) {
      toast.error('Tu navegador no soporta reconocimiento de voz.');
      return;
    }

    if (!window.isSecureContext) {
      toast.error('El micrófono requiere HTTPS o localhost (no funciona por IP HTTP).');
      return;
    }

    if (isListening) {
      recognitionRef.current?.stop();
    } else {
      try {
        recognitionRef.current?.start();
      } catch (e) {
        console.error(e);
        setIsListening(false);
      }
    }
  };

  if (!isSupported) return null;

  return (
    <div className={cn('inline-flex items-center gap-2', className)}>
      {isListening && liveTranscript && (
        <span className="hidden sm:inline-block max-w-[200px] truncate text-xs text-muted-foreground bg-muted px-2.5 py-1 rounded-full">
          “{liveTranscript}”
        </span>
      )}
      <Button
        type="button"
        variant={isListening ? 'destructive' : 'outline'}
        size="sm"
        onClick={toggleListening}
        title={`Dictar ${transactionType === 'expense' ? 'gasto' : 'ingreso'}: cuenta, cantidad y categoría`}
        className={cn(
          'h-9 px-3 rounded-xl font-bold text-xs gap-1.5 transition-all shrink-0 cursor-pointer',
          isListening
            ? 'animate-pulse shadow-md shadow-destructive/30'
            : 'border-primary/30 bg-primary/10 text-primary hover:bg-primary/20'
        )}
        aria-label={`Dictar ${transactionType === 'expense' ? 'gasto' : 'ingreso'} por voz`}
      >
        {isListening ? (
          <>
            <MicOff className="w-3.5 h-3.5" />
            <span>Escuchando...</span>
          </>
        ) : (
          <>
            <Mic className="w-3.5 h-3.5" />
            <span>Voz</span>
          </>
        )}
      </Button>
    </div>
  );
}
