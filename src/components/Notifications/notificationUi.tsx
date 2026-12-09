import React from 'react';
import { Megaphone, MessageSquare, Share2, Ticket, RefreshCw } from 'lucide-react';
import type { NotificationType } from '../../hooks/useNotifications';

const TYPE_STYLE: Record<NotificationType, { icon: React.ElementType; color: string; label: string }> = {
  ticket_new: { icon: Ticket, color: 'bg-red-50 text-red-600', label: 'Tickets' },
  ticket_comment: { icon: MessageSquare, color: 'bg-amber-50 text-amber-600', label: 'Tickets' },
  ticket_status: { icon: RefreshCw, color: 'bg-blue-50 text-blue-600', label: 'Tickets' },
  project_share: { icon: Share2, color: 'bg-cyan-50 text-cyan-700', label: 'Projects' },
  announcement: { icon: Megaphone, color: 'bg-orange-50 text-orange-600', label: 'News' },
};

export const NotificationIcon: React.FC<{ type: NotificationType; className?: string }> = ({ type, className = '' }) => {
  const style = TYPE_STYLE[type] ?? TYPE_STYLE.announcement;
  const Icon = style.icon;
  return (
    <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${style.color} ${className}`}>
      <Icon className="h-4 w-4" />
    </span>
  );
};

export function notificationCategory(type: NotificationType): string {
  return (TYPE_STYLE[type] ?? TYPE_STYLE.announcement).label;
}

export function timeAgo(iso: string): string {
  const seconds = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (seconds < 60) return 'just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days} d ago`;
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

/** In-app paths start with "/"; anything else is opened as an external link. */
export function isInternalLink(link: string): boolean {
  return link.startsWith('/') && !link.startsWith('//');
}
