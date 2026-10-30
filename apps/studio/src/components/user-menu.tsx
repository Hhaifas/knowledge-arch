'use client';

import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@knowledge-arch/ui/react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Languages, LogOut, Monitor, Moon, Sun, UserRound } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useTheme } from 'next-themes';
import { LOCALE_COOKIE, type Locale } from '@/i18n/locales';
import { auth } from '@/lib/auth';

export function useSession() {
  return useQuery({ queryKey: ['session'], queryFn: auth.getSession, staleTime: 60_000 });
}

export function UserMenu() {
  const t = useTranslations();
  const router = useRouter();
  const locale = useLocale();
  const queryClient = useQueryClient();
  const { theme, setTheme } = useTheme();
  const { data: user } = useSession();

  const setLocale = (next: Locale) => {
    document.cookie = `${LOCALE_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax`;
    router.refresh();
  };

  const signOut = async () => {
    await auth.signOut().catch(() => undefined);
    queryClient.clear();
    router.replace('/login');
  };

  const themes = [
    { value: 'light', label: t('header.themeLight'), icon: Sun },
    { value: 'dark', label: t('header.themeDark'), icon: Moon },
    { value: 'system', label: t('header.themeSystem'), icon: Monitor },
  ];

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={user?.name ?? 'Menu'}>
          <UserRound />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {user ? (
          <DropdownMenuLabel>
            <div className="font-medium text-foreground">{user.name}</div>
            <div>{user.email}</div>
          </DropdownMenuLabel>
        ) : null}
        <DropdownMenuSeparator />
        <DropdownMenuLabel>{t('header.theme')}</DropdownMenuLabel>
        {themes.map(({ value, label, icon: Icon }) => (
          <DropdownMenuItem key={value} onSelect={() => setTheme(value)}>
            <Icon />
            {label}
            {theme === value ? <Check className="ml-auto" /> : null}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuLabel>{t('header.language')}</DropdownMenuLabel>
        {(['id', 'en'] as const).map((value) => (
          <DropdownMenuItem key={value} onSelect={() => setLocale(value)}>
            <Languages />
            {value === 'id' ? 'Bahasa Indonesia' : 'English'}
            {locale === value ? <Check className="ml-auto" /> : null}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => void signOut()}>
          <LogOut />
          {t('auth.signOut')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
