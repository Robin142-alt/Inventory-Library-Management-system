import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ArrowDownLeft, ArrowUpRight, BookOpen, Clock, Package, Plus, Printer, X } from 'lucide-react';
import QRCode from 'qrcode';
import SmartSearch from '../components/SmartSearch';
import { apiFetch, hasPermission } from '../lib/api';

type TabKey = 'circulation' | 'catalog' | 'borrowers' | 'recovery';

function formatDate(value: string | null | undefined) {
  if (!value) return '-';
  return new Date(value).toLocaleDateString();
}

function createEmptyRecoverySummary() {
  return {
    overview: {
      active_count: 0,
      overdue_count: 0,
      due_soon_count: 0,
      student_count: 0,
      staff_count: 0,
      class_group_count: 0,
      teacher_group_count: 0,
      missing_count: 0,
      damaged_count: 0
    },
    by_class: [],
    overdue_by_subject: [],
    teacher_holds: [],
    exceptions: {
      missing_count: 0,
      damaged_count: 0,
      copies: []
    }
  };
}

function previewList(values: any[], max = 3) {
  const list = Array.isArray(values) ? values.filter(Boolean) : [];
  if (list.length === 0) return '-';
  const preview = list.slice(0, max).join(', ');
  return list.length > max ? `${preview} +${list.length - max}` : preview;
}

function classSetLabel(details: { loan_context?: string; assigned_subject?: string; assigned_class_name?: string; assigned_stream?: string; subject?: string }) {
  if (details?.loan_context !== 'CLASS_SET') return '';
  const subject = String(details?.assigned_subject || details?.subject || '').trim();
  const className = String(details?.assigned_class_name || '').trim();
  const stream = String(details?.assigned_stream || '').trim();
  return [subject, [className, stream].filter(Boolean).join(' ')].filter(Boolean).join(' - ');
}

function buildRecoverySummary(loans: any[], borrowers: any[], exceptionCopies: any[]) {
  const today = new Date().toISOString().split('T')[0];
  const weekAhead = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
  const borrowerMap = new Map((Array.isArray(borrowers) ? borrowers : []).map((borrower: any) => [String(borrower.id), borrower]));
  const activeLoans = (Array.isArray(loans) ? loans : [])
    .filter((loan: any) => loan.status === 'OUT')
    .map((loan: any) => {
      const borrower = borrowerMap.get(String(loan.borrower_id || '')) || {};
      return {
        ...loan,
        borrower_type: loan.borrower_type || borrower.borrower_type || '',
        borrower_class_name: loan.borrower_class_name || borrower.class_name || '',
        borrower_stream: loan.borrower_stream || borrower.stream || '',
        borrower_department_name: loan.borrower_department_name || borrower.department_name || ''
      };
    });

  const isOverdue = (dueDate: string) => Boolean(dueDate) && dueDate < today;
  const isDueSoon = (dueDate: string) => Boolean(dueDate) && dueDate >= today && dueDate <= weekAhead;
  const asSortedArray = (valueSet: Set<string>, limit = 999) => Array.from(valueSet).filter(Boolean).sort().slice(0, limit);

  const overdueLoans = activeLoans.filter((loan: any) => isOverdue(loan.due_date));
  const dueSoonLoans = activeLoans.filter((loan: any) => isDueSoon(loan.due_date));
  const studentLoans = activeLoans.filter((loan: any) => loan.borrower_type === 'STUDENT');
  const staffLoans = activeLoans.filter((loan: any) => loan.borrower_type === 'STAFF');

  const classMap = new Map<string, any>();
  studentLoans.forEach((loan: any) => {
    const className = String(loan.borrower_class_name || 'Unassigned').trim() || 'Unassigned';
    const stream = String(loan.borrower_stream || '').trim();
    const label = [className, stream].filter(Boolean).join(' ');
    const key = `${className}::${stream}`;
    if (!classMap.has(key)) {
      classMap.set(key, {
        key,
        label,
        active_count: 0,
        overdue_count: 0,
        due_soon_count: 0,
        borrowers: new Set<string>(),
        subjects: new Set<string>(),
        titles: new Set<string>(),
        copy_codes: []
      });
    }

    const entry = classMap.get(key);
    entry.active_count += 1;
    entry.borrowers.add(loan.borrower_name);
    entry.subjects.add(loan.subject || 'General');
    entry.titles.add(loan.title);
    entry.copy_codes.push(loan.copy_code);
    if (isOverdue(loan.due_date)) entry.overdue_count += 1;
    if (isDueSoon(loan.due_date)) entry.due_soon_count += 1;
  });

  const teacherMap = new Map<string, any>();
  staffLoans.forEach((loan: any) => {
    const contextLabel = classSetLabel(loan) || 'General hold';
    const key = loan.loan_context === 'CLASS_SET'
      ? `${loan.borrower_id}::${loan.assigned_class_name || ''}::${loan.assigned_stream || ''}::${loan.assigned_subject || loan.subject || ''}`
      : `${loan.borrower_id}::GENERAL`;
    if (!teacherMap.has(key)) {
      teacherMap.set(key, {
        key,
        borrower_id: loan.borrower_id,
        borrower_name: loan.borrower_name,
        borrower_code: loan.borrower_code,
        department_name: loan.borrower_department_name || 'Staff',
        loan_context: loan.loan_context || 'GENERAL',
        assigned_class_name: loan.assigned_class_name || '',
        assigned_stream: loan.assigned_stream || '',
        assigned_subject: loan.assigned_subject || '',
        context_label: contextLabel,
        active_count: 0,
        overdue_count: 0,
        titles: new Set<string>(),
        copy_codes: []
      });
    }

    const entry = teacherMap.get(key);
    entry.active_count += 1;
    entry.titles.add(loan.title);
    entry.copy_codes.push(loan.copy_code);
    if (isOverdue(loan.due_date)) entry.overdue_count += 1;
  });

  const subjectMap = new Map<string, any>();
  overdueLoans.forEach((loan: any) => {
    const subject = String(loan.subject || 'General').trim() || 'General';
    const classLevel = String(loan.class_level || '').trim();
    const key = `${subject}::${classLevel}`;
    if (!subjectMap.has(key)) {
      subjectMap.set(key, {
        key,
        subject,
        class_level: classLevel,
        overdue_count: 0,
        borrowers: new Set<string>(),
        titles: new Set<string>(),
        copy_codes: []
      });
    }

    const entry = subjectMap.get(key);
    entry.overdue_count += 1;
    entry.borrowers.add(loan.borrower_name);
    entry.titles.add(loan.title);
    entry.copy_codes.push(loan.copy_code);
  });

  const byClass = Array.from(classMap.values())
    .map((entry) => ({
      key: entry.key,
      label: entry.label,
      active_count: entry.active_count,
      overdue_count: entry.overdue_count,
      due_soon_count: entry.due_soon_count,
      borrower_count: entry.borrowers.size,
      subjects: asSortedArray(entry.subjects, 5),
      titles: asSortedArray(entry.titles, 6),
      copy_codes: entry.copy_codes
    }))
    .sort((a, b) => (
      b.overdue_count - a.overdue_count
      || b.active_count - a.active_count
      || a.label.localeCompare(b.label)
    ));

  const teacherHolds = Array.from(teacherMap.values())
    .map((entry) => ({
      key: entry.key,
      borrower_id: entry.borrower_id,
      borrower_name: entry.borrower_name,
      borrower_code: entry.borrower_code,
      department_name: entry.department_name,
      loan_context: entry.loan_context,
      assigned_class_name: entry.assigned_class_name,
      assigned_stream: entry.assigned_stream,
      assigned_subject: entry.assigned_subject,
      context_label: entry.context_label,
      active_count: entry.active_count,
      overdue_count: entry.overdue_count,
      title_count: entry.titles.size,
      titles: asSortedArray(entry.titles, 6),
      copy_codes: entry.copy_codes
    }))
    .sort((a, b) => (
      b.overdue_count - a.overdue_count
      || b.active_count - a.active_count
      || a.borrower_name.localeCompare(b.borrower_name)
    ));

  const overdueBySubject = Array.from(subjectMap.values())
    .map((entry) => ({
      key: entry.key,
      subject: entry.subject,
      class_level: entry.class_level,
      overdue_count: entry.overdue_count,
      borrower_count: entry.borrowers.size,
      titles: asSortedArray(entry.titles, 6),
      copy_codes: entry.copy_codes
    }))
    .sort((a, b) => (
      b.overdue_count - a.overdue_count
      || a.subject.localeCompare(b.subject)
      || a.class_level.localeCompare(b.class_level)
    ));

  const missingCopies = (Array.isArray(exceptionCopies) ? exceptionCopies : []).filter((copy: any) => copy.status === 'MISSING');
  const damagedCopies = (Array.isArray(exceptionCopies) ? exceptionCopies : []).filter((copy: any) => copy.status === 'DAMAGED');

  return {
    overview: {
      active_count: activeLoans.length,
      overdue_count: overdueLoans.length,
      due_soon_count: dueSoonLoans.length,
      student_count: studentLoans.length,
      staff_count: staffLoans.length,
      class_group_count: byClass.length,
      teacher_group_count: teacherHolds.length,
      missing_count: missingCopies.length,
      damaged_count: damagedCopies.length
    },
    by_class: byClass,
    overdue_by_subject: overdueBySubject,
    teacher_holds: teacherHolds,
    exceptions: {
      missing_count: missingCopies.length,
      damaged_count: damagedCopies.length,
      copies: [...missingCopies, ...damagedCopies]
    }
  };
}

function borrowerMeta(borrower: any) {
  if (borrower.borrower_type === 'STUDENT') {
    return [borrower.class_name, borrower.stream].filter(Boolean).join(' ');
  }
  return borrower.department_name || 'Staff';
}

function loanBadgeClass(status: string) {
  if (status === 'OUT') return 'badge-inuse';
  if (status === 'OVERDUE') return 'badge-damaged';
  return 'badge-available';
}

export default function Textbooks({ user }: any) {
  const canManageLibrary = hasPermission(user, 'textbooks:manage');
  const canManageBorrowers = hasPermission(user, 'borrowers:manage') || hasPermission(user, 'students:manage');

  const [tab, setTab] = useState<TabKey>('circulation');
  const [borrowers, setBorrowers] = useState<any[]>([]);
  const [departments, setDepartments] = useState<any[]>([]);
  const [titles, setTitles] = useState<any[]>([]);
  const [loans, setLoans] = useState<any[]>([]);
  const [recovery, setRecovery] = useState<any>(() => createEmptyRecoverySummary());
  const [selectedTitleId, setSelectedTitleId] = useState<number | null>(null);
  const [copies, setCopies] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [msg, setMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [scanIssueCode, setScanIssueCode] = useState('');
  const [issueCopy, setIssueCopy] = useState<any>(null);
  const [issueBorrower, setIssueBorrower] = useState<any>(null);
  const [issueDueDate, setIssueDueDate] = useState(new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString().split('T')[0]);
  const [issueNotes, setIssueNotes] = useState('');
  const [issuing, setIssuing] = useState(false);
  const [batchIssueCodes, setBatchIssueCodes] = useState('');
  const [batchIssueBorrower, setBatchIssueBorrower] = useState<any>(null);
  const [batchIssueDueDate, setBatchIssueDueDate] = useState(new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString().split('T')[0]);
  const [batchIssueNotes, setBatchIssueNotes] = useState('');
  const [batchIssuing, setBatchIssuing] = useState(false);
  const [batchIssueSummary, setBatchIssueSummary] = useState<any>(null);
  const [batchIssueMode, setBatchIssueMode] = useState<'STANDARD' | 'CLASS_SET'>('STANDARD');
  const [classSetForm, setClassSetForm] = useState({
    class_name: 'Form 1',
    stream: '',
    subject: ''
  });

  const [scanReturnCode, setScanReturnCode] = useState('');
  const [returnLookup, setReturnLookup] = useState<{ copy: any; active_loan: any } | null>(null);
  const [returnCondition, setReturnCondition] = useState('Good');
  const [returnNotes, setReturnNotes] = useState('');
  const [returning, setReturning] = useState(false);
  const [batchReturnCodes, setBatchReturnCodes] = useState('');
  const [batchReturnCondition, setBatchReturnCondition] = useState('Good');
  const [batchReturnNotes, setBatchReturnNotes] = useState('');
  const [batchReturning, setBatchReturning] = useState(false);
  const [batchReturnSummary, setBatchReturnSummary] = useState<any>(null);

  const [borrowerSearch, setBorrowerSearch] = useState('');
  const [borrowerModal, setBorrowerModal] = useState(false);
  const [borrowerSaving, setBorrowerSaving] = useState(false);
  const [borrowerForm, setBorrowerForm] = useState({
    borrower_type: 'STUDENT',
    code: '',
    full_name: '',
    class_name: 'Form 1',
    stream: '',
    department_id: ''
  });

  const [titleModal, setTitleModal] = useState(false);
  const [titleSaving, setTitleSaving] = useState(false);
  const [titleForm, setTitleForm] = useState({
    title: '',
    material_type: 'TEXTBOOK',
    subject: '',
    class_level: '',
    author: '',
    isbn: '',
    shelf_location: 'Library Shelf',
    default_loan_days: 90,
    copy_count: 1
  });
  const [addCopiesCount, setAddCopiesCount] = useState(1);
  const [addingCopies, setAddingCopies] = useState(false);

  const loadCopies = useCallback(async (titleId: number | null) => {
    if (!titleId) {
      setCopies([]);
      return;
    }

    try {
      const res = await apiFetch(`/library/copies?title_id=${titleId}`);
      const data = await res.json();
      setCopies(Array.isArray(data) ? data : []);
    } catch {
      setCopies([]);
    }
  }, []);

  const loadAll = useCallback(async (showLoading = false) => {
    if (showLoading) setLoading(true);
    else setRefreshing(true);

    try {
      const [borrowersRes, departmentsRes, titlesRes, loansRes] = await Promise.all([
        apiFetch('/borrowers?types=STUDENT,STAFF'),
        apiFetch('/departments'),
        apiFetch('/library/titles'),
        apiFetch('/library/loans?status=ALL')
      ]);

      const [borrowerData, departmentData, titleData, loanData] = await Promise.all([
        borrowersRes.json(),
        departmentsRes.json(),
        titlesRes.json(),
        loansRes.json()
      ]);

      setBorrowers(Array.isArray(borrowerData) ? borrowerData : []);
      setDepartments(Array.isArray(departmentData) ? departmentData : []);
      setTitles(Array.isArray(titleData) ? titleData : []);
      setLoans(Array.isArray(loanData) ? loanData : []);

      try {
        const [missingRes, damagedRes] = await Promise.all([
          apiFetch('/library/copies?status=MISSING'),
          apiFetch('/library/copies?status=DAMAGED')
        ]);
        const [missingData, damagedData] = await Promise.all([
          missingRes.json(),
          damagedRes.json()
        ]);
        setRecovery(buildRecoverySummary(
          Array.isArray(loanData) ? loanData : [],
          Array.isArray(borrowerData) ? borrowerData : [],
          [
            ...(Array.isArray(missingData) ? missingData : []),
            ...(Array.isArray(damagedData) ? damagedData : [])
          ]
        ));
      } catch {
        setRecovery(buildRecoverySummary(
          Array.isArray(loanData) ? loanData : [],
          Array.isArray(borrowerData) ? borrowerData : [],
          []
        ));
      }

      const fallbackTitleId = selectedTitleId && titleData.some((row: any) => row.id === selectedTitleId)
        ? selectedTitleId
        : (titleData[0]?.id || null);
      setSelectedTitleId(fallbackTitleId);
      await loadCopies(fallbackTitleId);
    } catch {
      setMsg({ type: 'error', text: 'Could not load library records right now.' });
      setRecovery(createEmptyRecoverySummary());
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [loadCopies, selectedTitleId]);

  useEffect(() => {
    loadAll(true);
  }, [loadAll]);

  const borrowerOptions = useMemo(() => borrowers.map((borrower: any) => ({
    value: borrower.id,
    label: `${borrower.full_name} (${borrower.code})`,
    meta: `${borrower.borrower_type === 'STUDENT' ? 'Student' : 'Staff'}${borrowerMeta(borrower) ? ` - ${borrowerMeta(borrower)}` : ''}`,
    borrower_type: borrower.borrower_type,
    class_name: borrower.class_name,
    stream: borrower.stream,
    department_name: borrower.department_name
  })), [borrowers]);

  const selectedTitle = useMemo(
    () => titles.find((title: any) => title.id === selectedTitleId) || null,
    [selectedTitleId, titles]
  );

  const totalCopies = titles.reduce((sum: number, title: any) => sum + Number(title.total_copies || 0), 0);
  const activeLoans = loans.filter((loan: any) => loan.status === 'OUT');
  const overdueLoans = activeLoans.filter((loan: any) => loan.due_date && new Date(loan.due_date) < new Date());
  const recoveryOverview = recovery?.overview || createEmptyRecoverySummary().overview;
  const recoveryExceptions = recovery?.exceptions || createEmptyRecoverySummary().exceptions;
  const batchIssueCanUseClassSet = !batchIssueBorrower || batchIssueBorrower.borrower_type === 'STAFF';

  const filteredBorrowers = borrowers.filter((borrower: any) => {
    const q = borrowerSearch.trim().toLowerCase();
    if (!q) return true;
    return [
      borrower.full_name,
      borrower.code,
      borrower.borrower_type,
      borrower.class_name,
      borrower.stream,
      borrower.department_name
    ].some((value) => String(value || '').toLowerCase().includes(q));
  });

  const loadCodesIntoBatchReturn = (copyCodes: any[], label: string) => {
    const cleanCodes = Array.from(new Set((Array.isArray(copyCodes) ? copyCodes : [])
      .map((code) => String(code || '').trim())
      .filter(Boolean)));

    if (cleanCodes.length === 0) {
      setMsg({ type: 'error', text: 'There are no copy codes ready to load for this recovery group.' });
      return;
    }

    setBatchReturnCodes(cleanCodes.join('\n'));
    setBatchReturnNotes(`${label} recovery`);
    setBatchReturnSummary(null);
    setTab('circulation');
    setMsg({ type: 'success', text: `Loaded ${cleanCodes.length} copy code(s) into Batch Return for ${label}.` });
  };

  const lookupCopy = async (code: string, mode: 'issue' | 'return') => {
    const cleanCode = code.trim();
    if (!cleanCode) return;

    setMsg(null);
    try {
      const res = await apiFetch(`/library/copies/lookup?code=${encodeURIComponent(cleanCode)}`);
      const data = await res.json();

      if (!res.ok) {
        setMsg({ type: 'error', text: data.error || 'Copy not found.' });
        return;
      }

      if (mode === 'issue') {
        setIssueCopy(data.copy);
        setScanIssueCode(cleanCode);
        const days = Math.max(1, Number(data.copy?.default_loan_days || 14));
        setIssueDueDate(new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString().split('T')[0]);
      } else {
        setReturnLookup(data);
        setScanReturnCode(cleanCode);
      }
    } catch {
      setMsg({ type: 'error', text: 'Could not look up that copy right now.' });
    }
  };

  const handleIssue = async () => {
    if (!issueCopy || !issueBorrower) return;

    setIssuing(true);
    setMsg(null);
    try {
      const res = await apiFetch('/library/issue', {
        method: 'POST',
        body: JSON.stringify({
          copy_code: issueCopy.copy_code,
          borrower_id: issueBorrower.value,
          due_date: issueDueDate,
          notes: issueNotes
        })
      });
      const data = await res.json();

      if (res.ok) {
        setMsg({ type: 'success', text: data.message });
        setIssueCopy(null);
        setIssueBorrower(null);
        setIssueNotes('');
        setScanIssueCode('');
        await loadAll();
      } else {
        setMsg({ type: 'error', text: data.error || 'Could not issue this copy.' });
      }
    } catch {
      setMsg({ type: 'error', text: 'Could not issue this copy right now.' });
    } finally {
      setIssuing(false);
    }
  };

  const handleBatchIssue = async () => {
    if (!batchIssueBorrower || !batchIssueCodes.trim()) return;
    if (batchIssueMode === 'CLASS_SET' && batchIssueBorrower.borrower_type !== 'STAFF') {
      setMsg({ type: 'error', text: 'Teacher class sets can only be issued to a teacher or staff borrower.' });
      return;
    }
    if (batchIssueMode === 'CLASS_SET' && !classSetForm.class_name.trim()) {
      setMsg({ type: 'error', text: 'Choose the class receiving this teacher-held set.' });
      return;
    }
    if (batchIssueMode === 'CLASS_SET' && !classSetForm.subject.trim()) {
      setMsg({ type: 'error', text: 'Enter the subject for this teacher-held class set.' });
      return;
    }

    setBatchIssuing(true);
    setBatchIssueSummary(null);
    setMsg(null);
    try {
      const res = await apiFetch('/library/batch-issue', {
        method: 'POST',
        body: JSON.stringify({
          copy_codes: batchIssueCodes,
          borrower_id: batchIssueBorrower.value,
          due_date: batchIssueDueDate,
          notes: batchIssueNotes,
          loan_context: batchIssueMode,
          assigned_class_name: batchIssueMode === 'CLASS_SET' ? classSetForm.class_name : '',
          assigned_stream: batchIssueMode === 'CLASS_SET' ? classSetForm.stream : '',
          assigned_subject: batchIssueMode === 'CLASS_SET' ? classSetForm.subject : ''
        })
      });
      const data = await res.json();

      if (res.ok) {
        setMsg({ type: 'success', text: data.message });
        setBatchIssueSummary(data);
        setBatchIssueCodes('');
        setBatchIssueNotes('');
        setBatchIssueMode('STANDARD');
        setClassSetForm({
          class_name: 'Form 1',
          stream: '',
          subject: ''
        });
        await loadAll();
      } else {
        setMsg({ type: 'error', text: data.error || 'Could not issue the batch.' });
      }
    } catch {
      setMsg({ type: 'error', text: 'Could not issue the batch right now.' });
    } finally {
      setBatchIssuing(false);
    }
  };

  const handleReturn = async () => {
    if (!returnLookup?.active_loan) return;

    setReturning(true);
    setMsg(null);
    try {
      const res = await apiFetch('/library/return', {
        method: 'POST',
        body: JSON.stringify({
          loan_id: returnLookup.active_loan.id,
          condition: returnCondition,
          notes: returnNotes
        })
      });
      const data = await res.json();

      if (res.ok) {
        setMsg({ type: 'success', text: data.message });
        setReturnLookup(null);
        setScanReturnCode('');
        setReturnNotes('');
        setReturnCondition('Good');
        await loadAll();
      } else {
        setMsg({ type: 'error', text: data.error || 'Could not return this copy.' });
      }
    } catch {
      setMsg({ type: 'error', text: 'Could not return this copy right now.' });
    } finally {
      setReturning(false);
    }
  };

  const handleBatchReturn = async () => {
    if (!batchReturnCodes.trim()) return;

    setBatchReturning(true);
    setBatchReturnSummary(null);
    setMsg(null);
    try {
      const res = await apiFetch('/library/batch-return', {
        method: 'POST',
        body: JSON.stringify({
          copy_codes: batchReturnCodes,
          condition: batchReturnCondition,
          notes: batchReturnNotes
        })
      });
      const data = await res.json();

      if (res.ok) {
        setMsg({ type: 'success', text: data.message });
        setBatchReturnSummary(data);
        setBatchReturnCodes('');
        setBatchReturnNotes('');
        await loadAll();
      } else {
        setMsg({ type: 'error', text: data.error || 'Could not return the batch.' });
      }
    } catch {
      setMsg({ type: 'error', text: 'Could not return the batch right now.' });
    } finally {
      setBatchReturning(false);
    }
  };

  const handleAddBorrower = async (e: React.FormEvent) => {
    e.preventDefault();
    setBorrowerSaving(true);
    setMsg(null);

    try {
      const res = await apiFetch('/borrowers', {
        method: 'POST',
        body: JSON.stringify({
          ...borrowerForm,
          department_id: borrowerForm.borrower_type === 'STAFF' ? borrowerForm.department_id || null : null
        })
      });
      const data = await res.json();

      if (res.ok) {
        setMsg({ type: 'success', text: `${borrowerForm.full_name} added to the borrower register.` });
        setBorrowerModal(false);
        setBorrowerForm({
          borrower_type: 'STUDENT',
          code: '',
          full_name: '',
          class_name: 'Form 1',
          stream: '',
          department_id: ''
        });
        await loadAll();
      } else {
        setMsg({ type: 'error', text: data.error || 'Could not add borrower.' });
      }
    } catch {
      setMsg({ type: 'error', text: 'Could not add borrower right now.' });
    } finally {
      setBorrowerSaving(false);
    }
  };

  const handleCreateTitle = async (e: React.FormEvent) => {
    e.preventDefault();
    setTitleSaving(true);
    setMsg(null);

    try {
      const res = await apiFetch('/library/titles', {
        method: 'POST',
        body: JSON.stringify(titleForm)
      });
      const data = await res.json();

      if (res.ok) {
        setMsg({ type: 'success', text: `${titleForm.title} added to the library catalog.` });
        setTitleModal(false);
        setTitleForm({
          title: '',
          material_type: 'TEXTBOOK',
          subject: '',
          class_level: '',
          author: '',
          isbn: '',
          shelf_location: 'Library Shelf',
          default_loan_days: 90,
          copy_count: 1
        });
        await loadAll();
        if (data.id) {
          setSelectedTitleId(data.id);
          await loadCopies(data.id);
        }
      } else {
        setMsg({ type: 'error', text: data.error || 'Could not add library title.' });
      }
    } catch {
      setMsg({ type: 'error', text: 'Could not add library title right now.' });
    } finally {
      setTitleSaving(false);
    }
  };

  const handleAddCopies = async () => {
    if (!selectedTitleId) return;

    setAddingCopies(true);
    setMsg(null);
    try {
      const res = await apiFetch(`/library/titles/${selectedTitleId}/copies`, {
        method: 'POST',
        body: JSON.stringify({
          count: addCopiesCount,
          shelf_location: selectedTitle?.shelf_location || 'Library Shelf'
        })
      });
      const data = await res.json();

      if (res.ok) {
        setMsg({ type: 'success', text: data.message });
        setAddCopiesCount(1);
        await loadAll();
      } else {
        setMsg({ type: 'error', text: data.error || 'Could not add copies.' });
      }
    } catch {
      setMsg({ type: 'error', text: 'Could not add copies right now.' });
    } finally {
      setAddingCopies(false);
    }
  };

  const printLabels = async () => {
    if (!selectedTitle || copies.length === 0) return;

    const labels = await Promise.all(copies.map(async (copy: any) => {
      const qrImage = await QRCode.toDataURL(copy.qr_payload, {
        margin: 1,
        width: 180,
        color: { dark: '#111827', light: '#ffffff' }
      });
      return `
      <div class="label">
        <div class="school">St. Clare's Library</div>
        <div class="title">${selectedTitle.title}</div>
        <div class="qr"><img src="${qrImage}" alt="${copy.copy_code}" /></div>
        <div class="code">${copy.copy_code}</div>
        <div class="meta">${selectedTitle.subject || 'General'}${selectedTitle.class_level ? ` • ${selectedTitle.class_level}` : ''}</div>
        <div class="meta">Scan value: ${copy.qr_payload}</div>
      </div>
    `;
    }));
    const printable = labels.join('');

    const popup = window.open('', '_blank', 'width=900,height=700');
    if (!popup) return;

    popup.document.write(`
      <html>
        <head>
          <title>${selectedTitle.title} Labels</title>
          <style>
            body { font-family: Arial, sans-serif; padding: 24px; color: #111827; }
            .grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; }
            .label { border: 1px solid #d1d5db; border-radius: 8px; padding: 16px; min-height: 240px; display: flex; flex-direction: column; gap: 8px; }
            .school { font-size: 11px; text-transform: uppercase; color: #6b7280; margin-bottom: 8px; }
            .title { font-weight: 700; margin-bottom: 8px; }
            .qr img { width: 160px; height: 160px; display: block; }
            .code { font-size: 22px; font-weight: 800; letter-spacing: 1px; }
            .meta { font-size: 12px; color: #374151; margin-top: 4px; }
          </style>
        </head>
        <body>
          <h1>${selectedTitle.title}</h1>
          <p>Each label contains a scannable QR code and the same copy code printed in text.</p>
          <div class="grid">${printable}</div>
        </body>
      </html>
    `);
    popup.document.close();
    popup.focus();
    popup.print();
  };

  if (loading) {
    return <div className="loading" style={{ padding: 40, textAlign: 'center', color: 'var(--text-muted)' }}>Loading library...</div>;
  }

  return (
    <div className="animate-in">
      {msg && (
        <div className={msg.type === 'success' ? 'success-box' : 'error-box'} style={{ marginBottom: 16 }}>
          {msg.text}
        </div>
      )}

      <div className="stats-grid">
        <div className="stat-card">
          <div className="stat-icon blue"><BookOpen size={22} /></div>
          <div className="stat-info">
            <h3>{titles.length}</h3>
            <p>Library Titles</p>
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-icon green"><Package size={22} /></div>
          <div className="stat-info">
            <h3>{totalCopies}</h3>
            <p>Total Copies</p>
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-icon amber"><Clock size={22} /></div>
          <div className="stat-info">
            <h3>{activeLoans.length}</h3>
            <p>Copies Out</p>
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-icon red"><AlertTriangle size={22} /></div>
          <div className="stat-info">
            <h3>{overdueLoans.length}</h3>
            <p>Overdue Loans</p>
          </div>
        </div>
      </div>

      <div className="tabs" style={{ maxWidth: 960 }}>
        <button className={`tab-btn ${tab === 'circulation' ? 'active' : ''}`} onClick={() => setTab('circulation')}>
          Circulation
        </button>
        <button className={`tab-btn ${tab === 'catalog' ? 'active' : ''}`} onClick={() => setTab('catalog')}>
          Catalog
        </button>
        <button className={`tab-btn ${tab === 'borrowers' ? 'active' : ''}`} onClick={() => setTab('borrowers')}>
          Borrowers
        </button>
        <button className={`tab-btn ${tab === 'recovery' ? 'active' : ''}`} onClick={() => setTab('recovery')}>
          Recovery
        </button>
      </div>

      {tab === 'circulation' && (
        <>
          <div className="two-col">
            <div className="card">
              <div className="section-header">
                <div>
                  <div className="section-title">Issue by Scan</div>
                  <div className="section-sub">Scan the QR or type the copy code, then choose the borrower.</div>
                </div>
              </div>

              <div className="form-group">
                <label className="form-label">Copy Code</label>
                <div className="form-row">
                  <input
                    className="form-control"
                    value={scanIssueCode}
                    onChange={(e) => setScanIssueCode(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); lookupCopy(scanIssueCode, 'issue'); } }}
                    placeholder="Scan QR or type copy code..."
                  />
                  <button className="btn btn-ghost" type="button" onClick={() => lookupCopy(scanIssueCode, 'issue')}>
                    Find
                  </button>
                </div>
              </div>

              {issueCopy && (
                <div className="card" style={{ marginBottom: 16 }}>
                  <div style={{ fontWeight: 700 }}>{issueCopy.title}</div>
                  <div style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 4 }}>
                    {issueCopy.copy_code} • {issueCopy.subject || 'General'}{issueCopy.class_level ? ` • ${issueCopy.class_level}` : ''}
                  </div>
                  <div style={{ marginTop: 8 }}>
                    <span className={`badge ${issueCopy.status === 'AVAILABLE' ? 'badge-available' : 'badge-damaged'}`}>
                      {issueCopy.status}
                    </span>
                  </div>
                </div>
              )}

              <div className="form-group">
                <label className="form-label">Borrower</label>
                <SmartSearch
                  placeholder="Search borrower by name or code..."
                  items={borrowerOptions}
                  selectedLabel={issueBorrower ? `${issueBorrower.label} - ${issueBorrower.meta}` : null}
                  onSelect={(borrower: any) => setIssueBorrower(borrower)}
                  onClear={() => setIssueBorrower(null)}
                />
              </div>

              <div className="form-row">
                <div className="form-group">
                  <label className="form-label">Due Date</label>
                  <input className="form-control" type="date" value={issueDueDate} onChange={(e) => setIssueDueDate(e.target.value)} />
                </div>
                <div className="form-group">
                  <label className="form-label">Notes</label>
                  <input className="form-control" value={issueNotes} onChange={(e) => setIssueNotes(e.target.value)} placeholder="Optional issue note" />
                </div>
              </div>

              <button className="btn btn-primary btn-full" disabled={!canManageLibrary || !issueCopy || !issueBorrower || issuing || issueCopy?.status !== 'AVAILABLE'} onClick={handleIssue}>
                <ArrowUpRight size={16} />
                {issuing ? 'Issuing...' : canManageLibrary ? 'Issue Copy' : 'Read Only'}
              </button>
            </div>

            <div className="card">
              <div className="section-header">
                <div>
                  <div className="section-title">Return by Scan</div>
                  <div className="section-sub">Scan the same QR to pull up the active loan immediately.</div>
                </div>
              </div>

              <div className="form-group">
                <label className="form-label">Copy Code</label>
                <div className="form-row">
                  <input
                    className="form-control"
                    value={scanReturnCode}
                    onChange={(e) => setScanReturnCode(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); lookupCopy(scanReturnCode, 'return'); } }}
                    placeholder="Scan QR or type copy code..."
                  />
                  <button className="btn btn-ghost" type="button" onClick={() => lookupCopy(scanReturnCode, 'return')}>
                    Find
                  </button>
                </div>
              </div>

              {!returnLookup ? (
                <div className="empty-state" style={{ padding: '24px 12px' }}>
                  <BookOpen size={28} color="var(--border)" />
                  <p>Scan a copy to load its current loan record.</p>
                </div>
              ) : !returnLookup.active_loan ? (
                <div className="empty-state" style={{ padding: '24px 12px' }}>
                  <Package size={28} color="var(--border)" />
                  <p>{returnLookup.copy.title} is not currently on loan.</p>
                </div>
              ) : (
                <>
                  <div className="held-item" style={{ marginBottom: 16 }}>
                    <div className="held-item-info">
                      <strong>{returnLookup.copy.title}</strong>
                      <small>{returnLookup.copy.copy_code} • {returnLookup.active_loan.borrower_name} • Due {formatDate(returnLookup.active_loan.due_date)}</small>
                      {returnLookup.active_loan.loan_context === 'CLASS_SET' && (
                        <small>{classSetLabel(returnLookup.active_loan)} class set</small>
                      )}
                    </div>
                  </div>

                  <div className="form-row">
                    <div className="form-group">
                      <label className="form-label">Condition</label>
                      <select className="form-control" value={returnCondition} onChange={(e) => setReturnCondition(e.target.value)}>
                        <option value="Good">Good</option>
                        <option value="Damaged">Damaged</option>
                        <option value="Missing">Missing</option>
                      </select>
                    </div>
                    <div className="form-group">
                      <label className="form-label">Notes</label>
                      <input className="form-control" value={returnNotes} onChange={(e) => setReturnNotes(e.target.value)} placeholder="Optional return note" />
                    </div>
                  </div>

                  <button className="btn btn-success btn-full" disabled={!canManageLibrary || returning} onClick={handleReturn}>
                    <ArrowDownLeft size={16} />
                    {returning ? 'Returning...' : 'Return Copy'}
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="two-col" style={{ marginTop: 16 }}>
            <div className="card">
              <div className="section-header">
                <div>
                  <div className="section-title">Batch Issue</div>
                  <div className="section-sub">Scan or paste many copy codes to issue a class set to one borrower.</div>
                </div>
              </div>

              <div className="form-group">
                <label className="form-label">Borrower</label>
                <SmartSearch
                  placeholder="Search borrower by name or code..."
                  items={borrowerOptions}
                  selectedLabel={batchIssueBorrower ? `${batchIssueBorrower.label} - ${batchIssueBorrower.meta}` : null}
                  onSelect={(borrower: any) => {
                    setBatchIssueBorrower(borrower);
                    if (borrower?.borrower_type !== 'STAFF') {
                      setBatchIssueMode('STANDARD');
                    }
                  }}
                  onClear={() => {
                    setBatchIssueBorrower(null);
                    setBatchIssueMode('STANDARD');
                  }}
                />
              </div>

              <div className="form-group">
                <label className="form-label">Issue Mode</label>
                <div className="tabs" style={{ maxWidth: 360, marginBottom: 0 }}>
                  <button className={`tab-btn ${batchIssueMode === 'STANDARD' ? 'active' : ''}`} type="button" onClick={() => setBatchIssueMode('STANDARD')}>
                    Regular Loan
                  </button>
                  <button
                    className={`tab-btn ${batchIssueMode === 'CLASS_SET' ? 'active' : ''}`}
                    type="button"
                    onClick={() => setBatchIssueMode('CLASS_SET')}
                    disabled={!batchIssueCanUseClassSet}
                    title={!batchIssueCanUseClassSet ? 'Choose a teacher or staff borrower first' : 'Issue as a teacher-held class set'}
                  >
                    Teacher Class Set
                  </button>
                </div>
                {batchIssueMode === 'CLASS_SET' && (
                  <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 8 }}>
                    The teacher becomes responsible for this subject set for one class or stream.
                  </div>
                )}
              </div>

              {batchIssueMode === 'CLASS_SET' && (
                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label">Class</label>
                    <select className="form-control" value={classSetForm.class_name} onChange={(e) => setClassSetForm({ ...classSetForm, class_name: e.target.value })}>
                      <option value="Form 1">Form 1</option>
                      <option value="Form 2">Form 2</option>
                      <option value="Form 3">Form 3</option>
                      <option value="Form 4">Form 4</option>
                    </select>
                  </div>
                  <div className="form-group">
                    <label className="form-label">Stream</label>
                    <input className="form-control" value={classSetForm.stream} onChange={(e) => setClassSetForm({ ...classSetForm, stream: e.target.value })} placeholder="North / East / Red" />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Subject</label>
                    <input className="form-control" value={classSetForm.subject} onChange={(e) => setClassSetForm({ ...classSetForm, subject: e.target.value })} placeholder="Biology / English / Maths" />
                  </div>
                </div>
              )}

              <div className="form-group">
                <label className="form-label">Copy Codes</label>
                <textarea
                  className="form-control"
                  rows={6}
                  value={batchIssueCodes}
                  onChange={(e) => setBatchIssueCodes(e.target.value)}
                  placeholder="Paste or scan one code per line..."
                />
              </div>

              <div className="form-row">
                <div className="form-group">
                  <label className="form-label">Due Date</label>
                  <input className="form-control" type="date" value={batchIssueDueDate} onChange={(e) => setBatchIssueDueDate(e.target.value)} />
                </div>
                <div className="form-group">
                  <label className="form-label">Notes</label>
                  <input className="form-control" value={batchIssueNotes} onChange={(e) => setBatchIssueNotes(e.target.value)} placeholder="Class set / lesson note" />
                </div>
              </div>

              <button className="btn btn-primary btn-full" disabled={!canManageLibrary || !batchIssueBorrower || !batchIssueCodes.trim() || batchIssuing} onClick={handleBatchIssue}>
                <ArrowUpRight size={16} />
                {batchIssuing ? 'Issuing...' : batchIssueMode === 'CLASS_SET' ? 'Issue Teacher Class Set' : 'Issue Batch'}
              </button>

              {batchIssueSummary && (
                <div className="card" style={{ marginTop: 16, padding: 16 }}>
                  <div style={{ fontWeight: 700, marginBottom: 8 }}>
                    {batchIssueSummary.success_count} issued, {batchIssueSummary.failure_count} failed
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 180, overflowY: 'auto' }}>
                    {(batchIssueSummary.results || []).map((entry: any) => (
                      <div key={`issue-${entry.copy_code}`} style={{ fontSize: 13, color: entry.ok ? 'var(--success)' : 'var(--danger)' }}>
                        {entry.copy_code}: {entry.ok ? 'Issued' : entry.error}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="card">
              <div className="section-header">
                <div>
                  <div className="section-title">Batch Return</div>
                  <div className="section-sub">Best for end-of-term recovery when many books come back together.</div>
                </div>
              </div>

              <div className="form-group">
                <label className="form-label">Copy Codes</label>
                <textarea
                  className="form-control"
                  rows={6}
                  value={batchReturnCodes}
                  onChange={(e) => setBatchReturnCodes(e.target.value)}
                  placeholder="Paste or scan one code per line..."
                />
              </div>

              <div className="form-row">
                <div className="form-group">
                  <label className="form-label">Condition</label>
                  <select className="form-control" value={batchReturnCondition} onChange={(e) => setBatchReturnCondition(e.target.value)}>
                    <option value="Good">Good</option>
                    <option value="Damaged">Damaged</option>
                    <option value="Missing">Missing</option>
                  </select>
                </div>
                <div className="form-group">
                  <label className="form-label">Notes</label>
                  <input className="form-control" value={batchReturnNotes} onChange={(e) => setBatchReturnNotes(e.target.value)} placeholder="Optional return note" />
                </div>
              </div>

              <button className="btn btn-success btn-full" disabled={!canManageLibrary || !batchReturnCodes.trim() || batchReturning} onClick={handleBatchReturn}>
                <ArrowDownLeft size={16} />
                {batchReturning ? 'Returning...' : 'Return Batch'}
              </button>

              {batchReturnSummary && (
                <div className="card" style={{ marginTop: 16, padding: 16 }}>
                  <div style={{ fontWeight: 700, marginBottom: 8 }}>
                    {batchReturnSummary.success_count} returned, {batchReturnSummary.failure_count} failed
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 180, overflowY: 'auto' }}>
                    {(batchReturnSummary.results || []).map((entry: any) => (
                      <div key={`return-${entry.copy_code}`} style={{ fontSize: 13, color: entry.ok ? 'var(--success)' : 'var(--danger)' }}>
                        {entry.copy_code}: {entry.ok ? `Returned as ${entry.status}` : entry.error}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="card" style={{ marginTop: 16 }}>
            <div className="section-header">
              <div>
                <div className="section-title">Attention Needed</div>
                <div className="section-sub">{overdueLoans.length} overdue loan(s)</div>
              </div>
              <button className="btn btn-ghost btn-sm" onClick={() => loadAll()} disabled={refreshing}>
                {refreshing ? 'Refreshing...' : 'Refresh'}
              </button>
            </div>

            <div className="alert-list">
              {overdueLoans.slice(0, 10).map((loan: any) => (
                <div className="alert-item warn" key={loan.id}>
                  <div className="alert-item-text">
                    <strong>{loan.title}</strong>
                    <span>{loan.copy_code} • {loan.borrower_name} • Due {formatDate(loan.due_date)}</span>
                  </div>
                </div>
              ))}

              {overdueLoans.length === 0 && (
                <div className="empty-state" style={{ padding: '32px 16px' }}>
                  <Clock size={28} color="var(--border)" />
                  <p>No overdue loans right now.</p>
                </div>
              )}
            </div>
          </div>
        </>
      )}

      {tab === 'catalog' && (
        <div className="two-col">
          <div className="card">
            <div className="section-header">
              <div>
                <div className="section-title">Library Catalog</div>
                <div className="section-sub">{titles.length} title(s) in the catalog</div>
              </div>
              {canManageLibrary && (
                <button className="btn btn-primary btn-sm" onClick={() => setTitleModal(true)}>
                  <Plus size={14} /> Add Title
                </button>
              )}
            </div>

            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Title</th>
                    <th>Available</th>
                    <th>Total</th>
                  </tr>
                </thead>
                <tbody>
                  {titles.length === 0 ? (
                    <tr><td colSpan={3} style={{ textAlign: 'center', padding: 24, color: 'var(--text-muted)' }}>No library titles yet.</td></tr>
                  ) : titles.map((title: any) => (
                    <tr key={title.id} style={{ background: selectedTitleId === title.id ? 'var(--primary-light)' : undefined, cursor: 'pointer' }} onClick={() => { setSelectedTitleId(title.id); loadCopies(title.id); }}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{title.title}</div>
                        <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{title.material_type} • {title.subject || 'General'}{title.class_level ? ` • ${title.class_level}` : ''}</div>
                      </td>
                      <td>{title.available_copies || 0}</td>
                      <td>{title.total_copies || 0}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="card">
            {!selectedTitle ? (
              <div className="empty-state" style={{ padding: '32px 16px' }}>
                <BookOpen size={28} color="var(--border)" />
                <p>Select a title to see its copies and label values.</p>
              </div>
            ) : (
              <>
                <div className="section-header">
                  <div>
                    <div className="section-title">{selectedTitle.title}</div>
                    <div className="section-sub">
                      {selectedTitle.material_type} • {selectedTitle.subject || 'General'}{selectedTitle.class_level ? ` • ${selectedTitle.class_level}` : ''}
                    </div>
                  </div>
                  <button className="btn btn-ghost btn-sm" onClick={printLabels} disabled={copies.length === 0}>
                    <Printer size={14} /> Print Labels
                  </button>
                </div>

                <div className="stats-grid" style={{ marginBottom: 16 }}>
                  <div className="stat-card" style={{ minHeight: 'unset' }}>
                    <div className="stat-info">
                      <h3>{selectedTitle.available_copies || 0}</h3>
                      <p>Available</p>
                    </div>
                  </div>
                  <div className="stat-card" style={{ minHeight: 'unset' }}>
                    <div className="stat-info">
                      <h3>{selectedTitle.out_copies || 0}</h3>
                      <p>Out</p>
                    </div>
                  </div>
                  <div className="stat-card" style={{ minHeight: 'unset' }}>
                    <div className="stat-info">
                      <h3>{selectedTitle.legacy_out_copies || 0}</h3>
                      <p>Legacy Out</p>
                    </div>
                  </div>
                </div>

                {canManageLibrary && (
                  <div className="form-row" style={{ marginBottom: 16 }}>
                    <div className="form-group">
                      <label className="form-label">Add More Copies</label>
                      <input className="form-control" type="number" min={1} value={addCopiesCount} onChange={(e) => setAddCopiesCount(Math.max(1, parseInt(e.target.value, 10) || 1))} />
                    </div>
                    <div className="form-group" style={{ display: 'flex', alignItems: 'flex-end' }}>
                      <button className="btn btn-primary btn-full" disabled={addingCopies} onClick={handleAddCopies}>
                        {addingCopies ? 'Adding...' : 'Add Copies'}
                      </button>
                    </div>
                  </div>
                )}

                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Copy</th>
                        <th>Status</th>
                        <th>QR Value</th>
                      </tr>
                    </thead>
                    <tbody>
                      {copies.length === 0 ? (
                        <tr><td colSpan={3} style={{ textAlign: 'center', padding: 24, color: 'var(--text-muted)' }}>No copies yet for this title.</td></tr>
                      ) : copies.map((copy: any) => (
                        <tr key={copy.id}>
                          <td>
                            <div style={{ fontWeight: 600 }}>{copy.copy_code}</div>
                            <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{copy.borrower_name || copy.shelf_location || selectedTitle.shelf_location || '-'}</div>
                          </td>
                          <td><span className={`badge ${copy.status === 'AVAILABLE' ? 'badge-available' : copy.status === 'LEGACY_OUT' ? 'badge-blue' : 'badge-inuse'}`}>{copy.status}</span></td>
                          <td style={{ fontSize: 12, color: 'var(--text-muted)' }}>{copy.qr_payload}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {tab === 'borrowers' && (
        <div className="two-col">
          <div className="card">
            <div className="section-header">
              <div>
                <div className="section-title">Borrower Register</div>
                <div className="section-sub">{borrowers.length} borrower record(s)</div>
              </div>
              {canManageBorrowers && (
                <button className="btn btn-primary btn-sm" onClick={() => setBorrowerModal(true)}>
                  <Plus size={14} /> Add Borrower
                </button>
              )}
            </div>

            <div className="search-input-wrap" style={{ marginBottom: 14 }}>
              <input value={borrowerSearch} onChange={(e) => setBorrowerSearch(e.target.value)} placeholder="Filter by name, code, class, or department..." />
            </div>

            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Borrower</th>
                    <th>Type</th>
                    <th>Code</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredBorrowers.length === 0 ? (
                    <tr><td colSpan={3} style={{ textAlign: 'center', padding: 24, color: 'var(--text-muted)' }}>No borrowers match this filter.</td></tr>
                  ) : filteredBorrowers.slice(0, 20).map((borrower: any) => (
                    <tr key={borrower.id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{borrower.full_name}</div>
                        <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{borrowerMeta(borrower) || '-'}</div>
                      </td>
                      <td>{borrower.borrower_type}</td>
                      <td>{borrower.code}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="card">
            <div className="section-header">
              <div>
                <div className="section-title">Current Loans</div>
                <div className="section-sub">{activeLoans.length} copy/copies currently out</div>
              </div>
            </div>

            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Copy</th>
                    <th>Borrower</th>
                    <th>Due</th>
                  </tr>
                </thead>
                <tbody>
                  {activeLoans.length === 0 ? (
                    <tr><td colSpan={3} style={{ textAlign: 'center', padding: 24, color: 'var(--text-muted)' }}>No active library loans yet.</td></tr>
                  ) : activeLoans.slice(0, 20).map((loan: any) => {
                    const overdue = loan.due_date && new Date(loan.due_date) < new Date();
                    return (
                      <tr key={loan.id}>
                        <td>
                          <div style={{ fontWeight: 600 }}>{loan.copy_code}</div>
                          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{loan.title}</div>
                          {loan.loan_context === 'CLASS_SET' && (
                            <div style={{ fontSize: 12, color: 'var(--info)' }}>{classSetLabel(loan)} class set</div>
                          )}
                        </td>
                        <td>
                          <div>{loan.borrower_name}</div>
                          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                            {loan.borrower_code}{loan.borrower_department_name ? ` • ${loan.borrower_department_name}` : ''}
                          </div>
                        </td>
                        <td>
                          <span className={`badge ${loanBadgeClass(overdue ? 'OVERDUE' : loan.status)}`}>
                            {formatDate(loan.due_date)}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'recovery' && (
        <>
          <div className="section-header" style={{ marginTop: 4 }}>
            <div>
              <div className="section-title">Recovery Desk</div>
              <div className="section-sub">Work by class, subject, or teacher and push the exact copy codes into batch return.</div>
            </div>
            <button className="btn btn-ghost btn-sm" onClick={() => loadAll()} disabled={refreshing}>
              {refreshing ? 'Refreshing...' : 'Refresh'}
            </button>
          </div>

          <div className="stats-grid">
            <div className="stat-card">
              <div className="stat-icon blue"><BookOpen size={22} /></div>
              <div className="stat-info">
                <h3>{recoveryOverview.student_count || 0}</h3>
                <p>Student Copies Out</p>
              </div>
            </div>
            <div className="stat-card">
              <div className="stat-icon amber"><Clock size={22} /></div>
              <div className="stat-info">
                <h3>{recoveryOverview.staff_count || 0}</h3>
                <p>Teacher-Held Copies</p>
              </div>
            </div>
            <div className="stat-card">
              <div className="stat-icon purple"><Package size={22} /></div>
              <div className="stat-info">
                <h3>{recoveryOverview.due_soon_count || 0}</h3>
                <p>Due Within 7 Days</p>
              </div>
            </div>
            <div className="stat-card">
              <div className="stat-icon red"><AlertTriangle size={22} /></div>
              <div className="stat-info">
                <h3>{(recoveryOverview.missing_count || 0) + (recoveryOverview.damaged_count || 0)}</h3>
                <p>{recoveryOverview.missing_count || 0} missing • {recoveryOverview.damaged_count || 0} damaged</p>
              </div>
            </div>
          </div>

          <div className="two-col">
            <div className="card">
              <div className="section-header">
                <div>
                  <div className="section-title">By Class / Stream</div>
                  <div className="section-sub">{recoveryOverview.class_group_count || 0} class group(s) with books still out</div>
                </div>
              </div>

              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Class</th>
                      <th>Out</th>
                      <th>Overdue</th>
                      <th>Subjects</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {(recovery.by_class || []).length === 0 ? (
                      <tr><td colSpan={5} style={{ textAlign: 'center', padding: 24, color: 'var(--text-muted)' }}>No student recovery groups right now.</td></tr>
                    ) : (recovery.by_class || []).slice(0, 16).map((entry: any) => (
                      <tr key={entry.key}>
                        <td>
                          <div style={{ fontWeight: 600 }}>{entry.label}</div>
                          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{entry.borrower_count} borrower(s) • {entry.due_soon_count || 0} due soon</div>
                        </td>
                        <td><span className="badge badge-blue">{entry.active_count}</span></td>
                        <td><span className={`badge ${entry.overdue_count > 0 ? 'badge-damaged' : 'badge-available'}`}>{entry.overdue_count}</span></td>
                        <td style={{ fontSize: 12, color: 'var(--text-muted)' }}>{previewList(entry.subjects, 2)}</td>
                        <td style={{ width: 1, whiteSpace: 'nowrap' }}>
                          {canManageLibrary ? (
                            <button className="btn btn-ghost btn-sm" onClick={() => loadCodesIntoBatchReturn(entry.copy_codes, entry.label)}>
                              Load Return
                            </button>
                          ) : (
                            <span className="badge badge-gray">View Only</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="card">
              <div className="section-header">
                <div>
                  <div className="section-title">Teacher-Held Sets</div>
                  <div className="section-sub">{recoveryOverview.teacher_group_count || 0} teacher/staff hold group(s), including class sets</div>
                </div>
              </div>

              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Teacher / Set</th>
                      <th>Out</th>
                      <th>Overdue</th>
                      <th>Titles</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {(recovery.teacher_holds || []).length === 0 ? (
                      <tr><td colSpan={5} style={{ textAlign: 'center', padding: 24, color: 'var(--text-muted)' }}>No teacher-held class sets right now.</td></tr>
                    ) : (recovery.teacher_holds || []).slice(0, 16).map((entry: any) => (
                      <tr key={entry.key || entry.borrower_id}>
                        <td>
                          <div style={{ fontWeight: 600 }}>{entry.borrower_name}</div>
                          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{entry.context_label}</div>
                          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{entry.department_name || 'Staff'} • {entry.borrower_code}</div>
                        </td>
                        <td><span className="badge badge-blue">{entry.active_count}</span></td>
                        <td><span className={`badge ${entry.overdue_count > 0 ? 'badge-damaged' : 'badge-available'}`}>{entry.overdue_count}</span></td>
                        <td style={{ fontSize: 12, color: 'var(--text-muted)' }}>{entry.title_count} title(s) • {previewList(entry.titles, 2)}</td>
                        <td style={{ width: 1, whiteSpace: 'nowrap' }}>
                          {canManageLibrary ? (
                            <button className="btn btn-ghost btn-sm" onClick={() => loadCodesIntoBatchReturn(entry.copy_codes, `${entry.borrower_name} ${entry.context_label}`)}>
                              Load Return
                            </button>
                          ) : (
                            <span className="badge badge-gray">View Only</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <div className="two-col" style={{ marginTop: 16 }}>
            <div className="card">
              <div className="section-header">
                <div>
                  <div className="section-title">Overdue by Subject</div>
                  <div className="section-sub">{recoveryOverview.overdue_count || 0} overdue copy/copies grouped by subject and class level</div>
                </div>
              </div>

              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Subject</th>
                      <th>Class</th>
                      <th>Overdue</th>
                      <th>Borrowers</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {(recovery.overdue_by_subject || []).length === 0 ? (
                      <tr><td colSpan={5} style={{ textAlign: 'center', padding: 24, color: 'var(--text-muted)' }}>No overdue subject groups right now.</td></tr>
                    ) : (recovery.overdue_by_subject || []).slice(0, 16).map((entry: any) => (
                      <tr key={entry.key}>
                        <td>
                          <div style={{ fontWeight: 600 }}>{entry.subject}</div>
                          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{previewList(entry.titles, 2)}</div>
                        </td>
                        <td>{entry.class_level || 'All'}</td>
                        <td><span className="badge badge-damaged">{entry.overdue_count}</span></td>
                        <td>{entry.borrower_count}</td>
                        <td style={{ width: 1, whiteSpace: 'nowrap' }}>
                          {canManageLibrary ? (
                            <button className="btn btn-ghost btn-sm" onClick={() => loadCodesIntoBatchReturn(entry.copy_codes, `${entry.subject} overdue`)}>
                              Load Return
                            </button>
                          ) : (
                            <span className="badge badge-gray">View Only</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="card">
              <div className="section-header">
                <div>
                  <div className="section-title">Copy Exceptions</div>
                  <div className="section-sub">Track damaged and missing copies that need follow-up.</div>
                </div>
              </div>

              <div className="alert-list">
                {(recoveryExceptions.copies || []).length === 0 ? (
                  <div className="empty-state" style={{ padding: '32px 16px' }}>
                    <Package size={28} color="var(--border)" />
                    <p>No damaged or missing library copies right now.</p>
                  </div>
                ) : (recoveryExceptions.copies || []).slice(0, 12).map((copy: any) => (
                  <div className={`alert-item ${copy.status === 'MISSING' ? 'warn' : ''}`} key={copy.id}>
                    <div className="alert-item-text">
                      <strong>{copy.title}</strong>
                      <span>{copy.copy_code} • {copy.subject || 'General'}{copy.class_level ? ` • ${copy.class_level}` : ''}</span>
                      <span>{copy.borrower_name ? `${copy.borrower_name} • ` : ''}{copy.shelf_location || 'Library Shelf'} • Updated {formatDate(copy.updated_at)}</span>
                    </div>
                    <span className={`badge ${copy.status === 'MISSING' ? 'badge-missing' : 'badge-damaged'}`}>
                      {copy.status}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </>
      )}

      {borrowerModal && canManageBorrowers && (
        <div className="modal-overlay" onClick={(e) => { if (e.target === e.currentTarget) setBorrowerModal(false); }}>
          <div className="modal animate-in">
            <div className="modal-header">
              <div className="modal-title">Add Borrower</div>
              <button className="icon-btn" onClick={() => setBorrowerModal(false)}><X size={18} /></button>
            </div>

            <form onSubmit={handleAddBorrower}>
              <div className="form-group">
                <label className="form-label">Borrower Type</label>
                <select className="form-control" value={borrowerForm.borrower_type} onChange={(e) => setBorrowerForm({ ...borrowerForm, borrower_type: e.target.value })}>
                  <option value="STUDENT">Student</option>
                  <option value="STAFF">Teacher / Staff</option>
                </select>
              </div>

              <div className="form-group">
                <label className="form-label">{borrowerForm.borrower_type === 'STUDENT' ? 'Admission Number' : 'Staff Code / Username'}</label>
                <input className="form-control" required value={borrowerForm.code} onChange={(e) => setBorrowerForm({ ...borrowerForm, code: e.target.value })} />
              </div>

              <div className="form-group">
                <label className="form-label">{borrowerForm.borrower_type === 'STUDENT' ? 'Student Name' : 'Teacher / Staff Name'}</label>
                <input className="form-control" required value={borrowerForm.full_name} onChange={(e) => setBorrowerForm({ ...borrowerForm, full_name: e.target.value })} />
              </div>

              {borrowerForm.borrower_type === 'STUDENT' ? (
                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label">Class</label>
                    <select className="form-control" value={borrowerForm.class_name} onChange={(e) => setBorrowerForm({ ...borrowerForm, class_name: e.target.value })}>
                      <option value="Form 1">Form 1</option>
                      <option value="Form 2">Form 2</option>
                      <option value="Form 3">Form 3</option>
                      <option value="Form 4">Form 4</option>
                    </select>
                  </div>
                  <div className="form-group">
                    <label className="form-label">Stream</label>
                    <input className="form-control" value={borrowerForm.stream} onChange={(e) => setBorrowerForm({ ...borrowerForm, stream: e.target.value })} placeholder="North / East / Red" />
                  </div>
                </div>
              ) : (
                <div className="form-group">
                  <label className="form-label">Department</label>
                  <select className="form-control" value={borrowerForm.department_id} onChange={(e) => setBorrowerForm({ ...borrowerForm, department_id: e.target.value })}>
                    <option value="">Select department...</option>
                    {departments.map((department: any) => <option key={department.id} value={department.id}>{department.name}</option>)}
                  </select>
                </div>
              )}

              <div style={{ display: 'flex', gap: 10, marginTop: 8 }}>
                <button type="button" className="btn btn-ghost" style={{ flex: 1 }} onClick={() => setBorrowerModal(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary" style={{ flex: 2 }} disabled={borrowerSaving}>
                  {borrowerSaving ? 'Saving...' : 'Save Borrower'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {titleModal && canManageLibrary && (
        <div className="modal-overlay" onClick={(e) => { if (e.target === e.currentTarget) setTitleModal(false); }}>
          <div className="modal animate-in">
            <div className="modal-header">
              <div className="modal-title">Add Library Title</div>
              <button className="icon-btn" onClick={() => setTitleModal(false)}><X size={18} /></button>
            </div>

            <form onSubmit={handleCreateTitle}>
              <div className="form-group">
                <label className="form-label">Title</label>
                <input className="form-control" required value={titleForm.title} onChange={(e) => setTitleForm({ ...titleForm, title: e.target.value })} />
              </div>

              <div className="form-row">
                <div className="form-group">
                  <label className="form-label">Material Type</label>
                  <select className="form-control" value={titleForm.material_type} onChange={(e) => setTitleForm({ ...titleForm, material_type: e.target.value, default_loan_days: e.target.value === 'TEXTBOOK' ? 90 : titleForm.default_loan_days })}>
                    <option value="TEXTBOOK">Textbook</option>
                    <option value="LIBRARY_BOOK">Library Book</option>
                    <option value="REFERENCE">Reference</option>
                  </select>
                </div>
                <div className="form-group">
                  <label className="form-label">Subject</label>
                  <input className="form-control" value={titleForm.subject} onChange={(e) => setTitleForm({ ...titleForm, subject: e.target.value })} />
                </div>
              </div>

              <div className="form-row">
                <div className="form-group">
                  <label className="form-label">Class Level</label>
                  <input className="form-control" value={titleForm.class_level} onChange={(e) => setTitleForm({ ...titleForm, class_level: e.target.value })} placeholder="Form 1 / All" />
                </div>
                <div className="form-group">
                  <label className="form-label">Author</label>
                  <input className="form-control" value={titleForm.author} onChange={(e) => setTitleForm({ ...titleForm, author: e.target.value })} />
                </div>
              </div>

              <div className="form-row">
                <div className="form-group">
                  <label className="form-label">ISBN</label>
                  <input className="form-control" value={titleForm.isbn} onChange={(e) => setTitleForm({ ...titleForm, isbn: e.target.value })} />
                </div>
                <div className="form-group">
                  <label className="form-label">Shelf Location</label>
                  <input className="form-control" value={titleForm.shelf_location} onChange={(e) => setTitleForm({ ...titleForm, shelf_location: e.target.value })} />
                </div>
              </div>

              <div className="form-row">
                <div className="form-group">
                  <label className="form-label">Loan Days</label>
                  <input className="form-control" type="number" min={1} value={titleForm.default_loan_days} onChange={(e) => setTitleForm({ ...titleForm, default_loan_days: Math.max(1, parseInt(e.target.value, 10) || 1) })} />
                </div>
                <div className="form-group">
                  <label className="form-label">Starting Copies</label>
                  <input className="form-control" type="number" min={1} value={titleForm.copy_count} onChange={(e) => setTitleForm({ ...titleForm, copy_count: Math.max(1, parseInt(e.target.value, 10) || 1) })} />
                </div>
              </div>

              <div style={{ display: 'flex', gap: 10, marginTop: 8 }}>
                <button type="button" className="btn btn-ghost" style={{ flex: 1 }} onClick={() => setTitleModal(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary" style={{ flex: 2 }} disabled={titleSaving}>
                  {titleSaving ? 'Saving...' : 'Save Title'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
