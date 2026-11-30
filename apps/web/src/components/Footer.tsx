import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';

/** `game` = the game this page is about, so "Rule book" opens that game's rules. */
export function Footer({ game }: { game?: string }) {
  const { t } = useTranslation();
  return (
    <footer className="footer">
      <Link to={game ? `/rules/${game}` : '/rules'} className="footer-link">
        {t('footer_rulebook')}
      </Link>
      <span>{t('legal.noMoney')}</span>
    </footer>
  );
}
