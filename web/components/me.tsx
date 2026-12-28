'use client';
import { createContext, useContext } from 'react';
import type { Me } from '@/lib/types';

export const MeContext = createContext<Me | null>(null);
/** The signed-in user. Only used inside the (app) layout, which waits for it. */
export const useMe = () => useContext(MeContext)!;
