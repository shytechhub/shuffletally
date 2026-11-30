import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';

export function Footer() {
  const { t } = useTranslation();
  return (
    <footer className="footer">
      <Link to="/rules" className="footer-link">
        {t('footer_rulebook')}
      </Link>
      <span>{t('legal.noMoney')}</span>
    </footer>
  );
}
