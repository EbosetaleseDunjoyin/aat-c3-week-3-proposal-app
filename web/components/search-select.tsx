'use client';
import { Command } from 'cmdk';
import { CheckIcon, ChevronDownIcon, SearchIcon } from 'lucide-react';
import { Popover } from 'radix-ui';
import { useState } from 'react';

interface Props {
  /** The id of the text that names this field. */
  labelledBy: string;
  /** Says what the search box finds. */
  search: string;
  value: string;
  options: [value: string, name: string][];
  onChange: (value: string) => void;
}

/** Without capitals and accents, so "osun" finds "Ọ̀ṣun". */
const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();

/** A select for lists that can grow long: type part of a name to find it. */
export function SearchSelect({ labelledBy, search, value, options, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const chosen = options.findIndex(([v]) => v === value);

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger
        role="combobox" aria-labelledby={labelledBy}
        className="flex h-10 w-full min-w-0 items-center justify-between gap-1.5 rounded-lg border border-input bg-card pr-2.5 pl-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30 dark:hover:bg-input/50"
      >
        <span className="truncate">{options[chosen]?.[1]}</span>
        <ChevronDownIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="start" sideOffset={4} collisionPadding={16} aria-label={search}
          className="z-50 w-64 max-w-[calc(100vw-2rem)] overflow-hidden rounded-lg bg-popover text-popover-foreground shadow-md ring-1 ring-foreground/10"
        >
          {/* An option goes by its place in the list, because two people can have the same name */}
          <Command label={search} defaultValue={String(chosen)} filter={(_, typed, [name] = ['']) => Number(plain(name).includes(plain(typed)))}>
            <div className="flex items-center gap-2 border-b px-3">
              <SearchIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
              <Command.Input placeholder={search} className="h-10 w-full bg-transparent text-base outline-none placeholder:text-muted-foreground md:text-sm" />
            </div>
            <Command.List className="max-h-64 overflow-y-auto p-1">
              <Command.Empty className="px-2 py-6 text-center text-sm text-muted-foreground">No match.</Command.Empty>
              {options.map(([v, name], i) => (
                <Command.Item
                  key={v} value={String(i)} keywords={[name]} onSelect={() => { onChange(v); setOpen(false); }}
                  className="flex cursor-default items-center justify-between gap-2 rounded-md px-2 py-2 text-sm wrap-anywhere select-none data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground"
                >
                  {name}{i === chosen && <CheckIcon aria-hidden className="size-4 shrink-0" />}
                </Command.Item>
              ))}
            </Command.List>
          </Command>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
