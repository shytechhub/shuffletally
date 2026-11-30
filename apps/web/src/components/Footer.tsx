import { RulesLink } from './RulesLink';
import { useTranslation } from 'react-i18next';

/** `game` = the game this page is about, so "Rule book" opens that game's rules. */
export function Footer({ game }: { game?: string }) {
  const { t } = useTranslation();
  return (
    <footer className="footer">
      <RulesLink game={game} className="footer-link">
        {t('footer_rulebook')}
      </RulesLink>
      <span>{t('legal.noMoney')}</span>
    </footer>
  );
}
