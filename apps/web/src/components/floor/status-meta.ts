import {
  CalendarClock,
  CheckCircle2,
  Receipt,
  UtensilsCrossed,
  type LucideIcon,
} from 'lucide-react';
import type { TableStatus } from '@mesa-norte/contracts';

export interface TableStatusMeta {
  label: string;
  shortLabel: string;
  icon: LucideIcon;
  badgeBg: string;
  badgeText: string;
  badgeBorder: string;
  cardBorder: string;
  cardAccentBg: string;
  accentBar: string;
}

export const TABLE_STATUS_META: Record<TableStatus, TableStatusMeta> = {
  libre: {
    label: 'Libre',
    shortLabel: 'Libre',
    icon: CheckCircle2,
    badgeBg: 'bg-[#E8F7F0]',
    badgeText: 'text-[#0B6640]',
    badgeBorder: 'border-[#9AD8BC]',
    cardBorder: 'border-[#B9E6D1]',
    cardAccentBg: 'bg-[#F5FCF9]',
    accentBar: 'bg-[#0F7A4D]',
  },
  ocupada: {
    label: 'Ocupada',
    shortLabel: 'Ocupada',
    icon: UtensilsCrossed,
    badgeBg: 'bg-[#EAF2FF]',
    badgeText: 'text-[#134B9A]',
    badgeBorder: 'border-[#9EC2FA]',
    cardBorder: 'border-[#B5D1FB]',
    cardAccentBg: 'bg-[#F5F9FF]',
    accentBar: 'bg-[#1557B0]',
  },
  reservada: {
    label: 'Reservada',
    shortLabel: 'Reservada',
    icon: CalendarClock,
    badgeBg: 'bg-[#F3EEFF]',
    badgeText: 'text-[#5B21B6]',
    badgeBorder: 'border-[#C4B5FD]',
    cardBorder: 'border-[#D3C7FE]',
    cardAccentBg: 'bg-[#FAF8FF]',
    accentBar: 'bg-[#6D28D9]',
  },
  cuenta_solicitada: {
    label: 'Cuenta solicitada',
    shortLabel: 'Cuenta',
    icon: Receipt,
    badgeBg: 'bg-[#FFF5E0]',
    badgeText: 'text-[#8C4300]',
    badgeBorder: 'border-[#F5C065]',
    cardBorder: 'border-[#F7CD82]',
    cardAccentBg: 'bg-[#FFFBF2]',
    accentBar: 'bg-[#C26200]',
  },
};
