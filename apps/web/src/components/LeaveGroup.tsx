import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { api, ApiError } from '../lib/api';

export function LeaveGroup({ groupId, isAdmin }: { groupId: string; isAdmin: boolean }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function leave() {
    setError(null);
    try {
      await api(`/groups/${groupId}/leave`, {});
      navigate('/', { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.code : 'network');
    }
  }

  return (
    <div className="stack">
      {!confirming ? (
        <button className="btn link danger" type="button" onClick={() => setConfirming(true)}>
          {t('leave.button')}
        </button>
      ) : (
        <div className="notice">
          <p>{t('leave.explain')}</p>
          {isAdmin && <p>{t('leave.adminNote')}</p>}
          <div className="row">
            <button className="btn link" type="button" onClick={() => setConfirming(false)}>
              {t('common.cancel')}
            </button>
            <button className="btn link danger" type="button" onClick={leave}>
              {t('leave.confirm')}
            </button>
          </div>
        </div>
      )}
      {error && <p className="error">{t(`errors.${error}`, t('errors.network'))}</p>}
    </div>
  );
}
