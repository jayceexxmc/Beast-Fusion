import { useEffect, useState, type FormEvent } from 'react';
import { Cake, Check, Save } from 'lucide-react';
import { supabase } from '@/lib/beast-db';
import { playerErrorMessage } from '@/lib/player-message';

type BirthdayState = {
  birthday_month: number | null;
  birthday_day: number | null;
  reward_sent_this_year: boolean;
};

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

function maxDay(month: number) {
  return new Date(2000, month, 0).getDate();
}

function asBirthdayState(value: unknown): BirthdayState {
  if (!value || typeof value !== 'object') throw new Error('Birthday settings returned an invalid response.');
  const record = value as Record<string, unknown>;
  return {
    birthday_month: typeof record.birthday_month === 'number' ? record.birthday_month : null,
    birthday_day: typeof record.birthday_day === 'number' ? record.birthday_day : null,
    reward_sent_this_year: record.reward_sent_this_year === true,
  };
}

export function BirthdaySettings({ notify }: { notify: (text: string, tone?: 'error' | 'success') => void }) {
  const [month, setMonth] = useState('');
  const [day, setDay] = useState('');
  const [rewardSent, setRewardSent] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    if (!supabase) {
      setError('Birthday settings are temporarily unavailable. Please try again later.');
      setLoading(false);
      return () => { alive = false; };
    }
    void (async () => {
      try {
        const { data, error: rpcError } = await supabase.rpc('bf_profile_birthday_state');
        if (rpcError) throw rpcError;
        if (!alive) return;
        const state = asBirthdayState(data);
        setMonth(state.birthday_month ? String(state.birthday_month) : '');
        setDay(state.birthday_day ? String(state.birthday_day) : '');
        setRewardSent(state.reward_sent_this_year);
        setError('');
      } catch (cause) {
        if (alive) setError(playerErrorMessage(cause, 'Birthday settings could not be loaded.'));
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, []);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!supabase || saving) return;
    const selectedMonth = month ? Number(month) : null;
    const selectedDay = day ? Number(day) : null;
    if ((selectedMonth === null) !== (selectedDay === null)) {
      setError('Choose both a month and a day, or clear both to remove your birthday.');
      return;
    }
    if (selectedMonth !== null && selectedDay !== null && selectedDay > maxDay(selectedMonth)) {
      setError('That month does not have the selected day.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const { data, error: rpcError } = await supabase.rpc('bf_profile_birthday_set', {
        p_month: selectedMonth,
        p_day: selectedDay,
      });
      if (rpcError) throw rpcError;
      const state = asBirthdayState(data);
      setMonth(state.birthday_month ? String(state.birthday_month) : '');
      setDay(state.birthday_day ? String(state.birthday_day) : '');
      setRewardSent(state.reward_sent_this_year);
      notify(selectedMonth === null ? 'Saved birthday date removed.' : 'Birthday date saved.', 'success');
    } catch (cause) {
      const message = playerErrorMessage(cause, 'Birthday settings could not be saved.');
      setError(message);
      notify(message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const days = month ? maxDay(Number(month)) : 31;
  return <section className="panel" style={{ margin: '18px 0' }} data-testid="panel-birthday-settings">
    <div className="eyebrow"><Cake size={13} /> Birthday gift</div>
    <h2 style={{ margin: '7px 0 8px' }}>Birthday Inbox reward</h2>
    <p className="subhead" style={{ fontSize: 13, maxWidth: 700 }}>
      Save your birthday to receive one Inbox gift each year: an exclusive party hat, cake sticker, and animated confetti border.
      Only the month and day are stored; no birth year is requested.
    </p>
    <form onSubmit={(event) => void save(event)} style={{ display: 'flex', alignItems: 'end', flexWrap: 'wrap', gap: 12, marginTop: 14 }}>
      <label style={{ display: 'grid', gap: 6, minWidth: 180 }}>
        <span className="row-sub">Month</span>
        <select className="input" value={month} onChange={(event) => {
          const nextMonth = event.target.value;
          setMonth(nextMonth);
          if (nextMonth && day && Number(day) > maxDay(Number(nextMonth))) setDay('');
        }} disabled={loading || saving} data-testid="select-birthday-month">
          <option value="">Choose month</option>
          {MONTHS.map((label, index) => <option value={index + 1} key={label}>{label}</option>)}
        </select>
      </label>
      <label style={{ display: 'grid', gap: 6, minWidth: 130 }}>
        <span className="row-sub">Day</span>
        <select className="input" value={day} onChange={(event) => setDay(event.target.value)} disabled={loading || saving} data-testid="select-birthday-day">
          <option value="">Choose day</option>
          {Array.from({ length: days }, (_, index) => index + 1).map((number) => <option value={number} key={number}>{number}</option>)}
        </select>
      </label>
      <button className="btn" type="submit" disabled={loading || saving || !supabase} data-testid="button-save-birthday">
        {saving ? 'Saving…' : 'Save birthday'}{saving ? null : <Save size={15} />}
      </button>
      {month && day && <span className="row-sub" role="status"><Check size={13} /> {MONTHS[Number(month) - 1]} {day}</span>}
    </form>
    {rewardSent && <p className="row-sub" style={{ marginTop: 12 }} data-testid="text-birthday-reward-sent">
      This year’s birthday gift has already been sent to your Inbox.
    </p>}
    <p className="row-sub" style={{ marginTop: 10 }}>
      Optional. You can change or remove the date. February 29 birthdays are honored on February 28 in non-leap years.
    </p>
    {error && <div className="notice error" role="alert" style={{ marginTop: 12 }} data-testid="error-birthday-settings">{error}</div>}
  </section>;
}
