'use client';
import { Monitor, Moon, Sun } from 'lucide-react';
import { useEffect, useState } from 'react';
import { applyTheme, savedTheme, saveTheme, type Theme, THEMES } from '@/lib/theme';
import { Select, SelectContent, SelectItem, SelectTrigger } from './ui/select';

const ICON = { light: Sun, dark: Moon, system: Monitor };

/** Only shown once signed in, which happens in the browser, so the saved choice can be read straight away. */
export function ThemePicker() {
  const [theme, setTheme] = useState(savedTheme);
  useEffect(() => {
    const sync = () => {
      setTheme(savedTheme());
      applyTheme();
    };
    applyTheme(); // the computer may have switched since the page loaded
    const computer = matchMedia('(prefers-color-scheme: dark)');
    computer.addEventListener('change', sync);
    window.addEventListener('storage', sync); // chosen in another tab
    return () => {
      computer.removeEventListener('change', sync);
      window.removeEventListener('storage', sync);
    };
  }, []);
  const Icon = ICON[theme];

  return (
    <Select value={theme} onValueChange={(next: Theme) => { saveTheme(next); setTheme(next); applyTheme(); }}>
      <SelectTrigger aria-label="Theme" className="w-full justify-start gap-3 border-transparent px-3 font-medium text-foreground/85 hover:text-foreground dark:bg-transparent dark:hover:bg-white/10 [&>svg:first-child]:size-[1.125rem]">
        <Icon aria-hidden /><span className="grow text-left">{THEMES[theme]}</span>
      </SelectTrigger>
      <SelectContent position="popper" align="start">
        {Object.entries(THEMES).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}
