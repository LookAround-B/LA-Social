"use client";

import { AlertTriangle, Lock, ArrowLeft, ArrowRight, BarChart3, Bell, CalendarClock, CalendarX2, CheckCheck, CheckCircle2, ChevronLeft, ChevronRight, CircleDashed, Copy, Download, ExternalLink, FilePen, FileText, Link2, List, Play, PlugZap, Plus, RefreshCw, RotateCw, Send, Share2, Trash2, Unplug, XCircle, Zap } from "lucide-react";
import { Icon, type IconProps } from "@astryxdesign/core/Icon";

// Server components can't hand an icon component to the client Icon, so they pass its name instead.
const ICONS = { AlertTriangle, Lock, ArrowLeft, ArrowRight, BarChart3, Bell, CalendarClock, CalendarX2, CheckCheck, CheckCircle2, ChevronLeft, ChevronRight, CircleDashed, Copy, Download, ExternalLink, FilePen, FileText, Link2, List, Play, PlugZap, Plus, RefreshCw, RotateCw, Send, Share2, Trash2, Unplug, XCircle, Zap };

export type AppIconName = keyof typeof ICONS;

export function AppIcon({ name, ...rest }: Omit<IconProps, "icon"> & { name: AppIconName }) {
  return <Icon icon={ICONS[name]} {...rest} />;
}
