import React, { useEffect, useState, useRef } from 'react';
import {
  Users,
  Shield,
  ShieldAlert,
  KeyRound,
  Plus,
  CheckCircle2,
  XCircle,
  LogOut,
  AlertCircle,
  X,
  ClipboardList,
  Edit3,
  Trash2,
  FileSpreadsheet,
  Upload,
  Check,
  Clock,
  FileText,
} from 'lucide-react';
import { AuthenticatedSession, CrmBootstrapData, DailyTaskItem, StaffUserProfile } from '../types';
import { crmApi } from '../services/crmApi';
import { formatPersianNumber, toPersianDigits, getTodayJalaliString } from '../utils/persian';
import {
  exportDailyTasksToExcel,
  downloadSampleDailyTasksTemplate,
  parseExcelOrCsvFile,
} from '../utils/excel';

interface StaffRolesViewProps {
  bootstrap: CrmBootstrapData;
  session: AuthenticatedSession;
  onRefresh: () => Promise<void>;
}

const CRM_MODULES_LIST: Array<{ key: string; label: string }> = [
  { key: 'my_workspace', label: 'میز کار من' },
  { key: 'contacts', label: 'اشخاص و شرکت‌ها (مشتریان)' },
  { key: 'leads', label: 'سرنخ‌های فروش' },
  { key: 'deals', label: 'معاملات و قیف فروش' },
  { key: 'activities', label: 'فعالیت‌ها، تماس‌ها و پیگیری‌ها' },
  { key: 'proformas', label: 'استعلام و پیش‌فاکتورها' },
  { key: 'orders', label: 'سفارشات فروش' },
  { key: 'warehouse', label: 'انبار، موجودی و حواله' },
  { key: 'price_lists', label: 'لیست قیمت و گریدها' },
  { key: 'cheques', label: 'چک‌ها و اسناد دریافتنی' },
  { key: 'finance', label: 'حسابداری، مطالبات و اعتبار' },
  { key: 'returns', label: 'مرجوعی و خسارت' },
  { key: 'sms', label: 'پنل پیامک و کمپین‌ها' },
  { key: 'automations', label: 'اتوماسیون و قواعد' },
  { key: 'reports', label: 'گزارشات و تحلیل عملکرد' },
  { key: 'goals', label: 'اهداف فروش و پورسانت' },
  { key: 'factories', label: 'کارخانجات و تامین‌کنندگان' },
  { key: 'forza', label: 'فرم‌های فورزا' },
  { key: 'support_tickets', label: 'تیکت‌ها و پشتیبانی' },
  { key: 'staff_roles', label: 'کارکنان، نقش‌ها و وظایف' },
  { key: 'integrations', label: 'اتصالات سایت و حسابداری' },
  { key: 'settings', label: 'تنظیمات سیستم' },
];

const CRM_ACTIONS_LIST: Array<{ key: string; label: string }> = [
  { key: 'view', label: 'مشاهده' },
  { key: 'create', label: 'ثبت جدید' },
  { key: 'edit', label: 'ویرایش' },
  { key: 'delete', label: 'حذف' },
  { key: 'approve', label: 'تایید مدیریت' },
  { key: 'export_excel', label: 'خروجی اکسل' },
  { key: 'import_excel', label: 'ورودی اکسل' },
  { key: 'assign', label: 'ارجاع به کارشناس' },
  { key: 'view_financials', label: 'مشاهده مالی' },
  { key: 'view_sensitive', label: 'مشاهده محرمانه' },
  { key: 'edit_price', label: 'تغییر قیمت' },
  { key: 'apply_discount', label: 'اعمال تخفیف' },
  { key: 'issue_proforma', label: 'صدور پیش‌فاکتور' },
  { key: 'issue_final_invoice', label: 'فاکتور نهایی' },
  { key: 'approve_payment', label: 'تایید پرداخت' },
  { key: 'warehouse_dispatch', label: 'حواله خروج انبار' },
  { key: 'manage_users', label: 'مدیریت کاربران' },
];

export default function StaffRolesView({ bootstrap, session, onRefresh }: StaffRolesViewProps) {
  const [tab, setTab] = useState<'users' | 'daily_tasks' | 'roles' | 'approvals' | 'security'>('users');
  const [sessions, setSessions] = useState<any[]>([]);
  const [showCreateUser, setShowCreateUser] = useState(false);
  const [editingUser, setEditingUser] = useState<StaffUserProfile | null>(null);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // New staff form
  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [jobTitle, setJobTitle] = useState('');
  const [departmentId, setDepartmentId] = useState('dept-sales-inperson');
  const [roleId, setRoleId] = useState('role-inperson-sales');
  const [dataScope, setDataScope] = useState<'own' | 'department' | 'assigned' | 'all'>('own');
  const [maxDiscountPercent, setMaxDiscountPercent] = useState(5);
  const [maxDealAmount, setMaxDealAmount] = useState(500_000_000);

  // Edit staff form
  const [editFullName, setEditFullName] = useState('');
  const [editJobTitle, setEditJobTitle] = useState('');
  const [editDepartmentId, setEditDepartmentId] = useState('');
  const [editRoleId, setEditRoleId] = useState('');
  const [editDataScope, setEditDataScope] = useState<'own' | 'department' | 'assigned' | 'all'>('own');
  const [editMaxDiscountPercent, setEditMaxDiscountPercent] = useState(5);
  const [editMaxDealAmount, setEditMaxDealAmount] = useState(500_000_000);
  const [editNewPassword, setEditNewPassword] = useState('');

  // Custom Role Creation / Editing Modal
  const [showRoleModal, setShowRoleModal] = useState(false);
  const [editingRoleId, setEditingRoleId] = useState<string | null>(null);
  const [roleName, setRoleName] = useState('');
  const [roleCode, setRoleCode] = useState('');
  const [roleDescription, setRoleDescription] = useState('');
  const [roleDefaultScope, setRoleDefaultScope] = useState<'own' | 'department' | 'assigned' | 'all'>('own');
  const [roleMaxDiscount, setRoleMaxDiscount] = useState(5);
  const [roleMaxDealAmount, setRoleMaxDealAmount] = useState(500_000_000);
  const [roleCanApprovePayment, setRoleCanApprovePayment] = useState(false);
  const [roleCanIssueFinalInvoice, setRoleCanIssueFinalInvoice] = useState(false);
  const [roleCanOverrideCredit, setRoleCanOverrideCredit] = useState(false);
  const [rolePermissions, setRolePermissions] = useState<Record<string, string[]>>({});

  // Daily Tasks State
  const [showTaskModal, setShowTaskModal] = useState(false);
  const [taskFilterAssignee, setTaskFilterAssignee] = useState<string>('all');
  const [taskFilterStatus, setTaskFilterStatus] = useState<string>('all');
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskDesc, setNewTaskDesc] = useState('');
  const [newTaskAssigneeId, setNewTaskAssigneeId] = useState('');
  const [newTaskDueDate, setNewTaskDueDate] = useState(getTodayJalaliString());
  const [newTaskPriority, setNewTaskPriority] = useState<'low' | 'medium' | 'high' | 'urgent'>('medium');
  const [newTaskEntityId, setNewTaskEntityId] = useState('');
  const [reportingTask, setReportingTask] = useState<DailyTaskItem | null>(null);
  const [completionReportText, setCompletionReportText] = useState('');
  const taskExcelInputRef = useRef<HTMLInputElement>(null);

  const staffUsers = bootstrap.staffUsers || [];
  const roles = bootstrap.roles || [];
  const departments = bootstrap.departments || [];
  const approvals = bootstrap.approvalRequests || [];
  const auditLogs = bootstrap.auditLogs || [];
  const dailyTasks = bootstrap.dailyTasks || [];
  const contacts = bootstrap.contacts || [];

  const isManagerOrAdmin =
    session.effective.isSuperAdmin ||
    session.user.isPrimaryAdmin ||
    (session.effective.permissions?.staff || []).includes('edit') ||
    (session.effective.permissions?.staff || []).includes('create');

  useEffect(() => {
    if (tab === 'security') {
      crmApi
        .listSessions()
        .then((res) => setSessions(res.data || []))
        .catch(() => {});
    }
  }, [tab]);

  useEffect(() => {
    if (!newTaskAssigneeId && staffUsers.length > 0) {
      setNewTaskAssigneeId(staffUsers[0].id);
    }
  }, [staffUsers, newTaskAssigneeId]);

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    try {
      await crmApi.createStaffUser({
        fullName: fullName.trim(),
        username: username.trim(),
        email: email.trim(),
        password,
        jobTitle: jobTitle.trim() || undefined,
        departmentId,
        roleIds: [roleId],
        dataScope,
        commercialLimits: {
          maxDiscountPercent: Number(maxDiscountPercent) || 0,
          maxDealAmount: Number(maxDealAmount) || 0,
        },
      });
      setShowCreateUser(false);
      setFullName('');
      setUsername('');
      setEmail('');
      setPassword('');
      setJobTitle('');
      setNotice({ type: 'ok', text: 'حساب کارمند جدید با موفقیت ایجاد شد و در کل سیستم فعال گردید.' });
      await onRefresh();
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'خطا در ایجاد کارمند' });
    }
  };

  const openEditUserModal = (u: StaffUserProfile) => {
    setEditingUser(u);
    setEditFullName(u.fullName);
    setEditJobTitle(u.jobTitle || '');
    setEditDepartmentId(u.departmentId || departments[0]?.id || 'dept-sales-inperson');
    setEditRoleId((u.roleIds && u.roleIds[0]) || roles[0]?.id || 'role-inperson-sales');
    setEditDataScope((u.dataScope as any) || 'own');
    setEditMaxDiscountPercent(u.commercialLimits?.maxDiscountPercent ?? 5);
    setEditMaxDealAmount(u.commercialLimits?.maxDealAmount ?? 500_000_000);
    setEditNewPassword('');
  };

  const handleSaveEditedUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    setBusyId(editingUser.id);
    try {
      const payload: Record<string, any> = {
        fullName: editFullName.trim(),
        jobTitle: editJobTitle.trim(),
        departmentId: editDepartmentId,
        roleIds: [editRoleId],
        dataScope: editDataScope,
        commercialLimits: {
          maxDiscountPercent: Number(editMaxDiscountPercent) || 0,
          maxDealAmount: Number(editMaxDealAmount) || 0,
        },
      };
      if (editNewPassword.trim().length >= 8) {
        payload.newPassword = editNewPassword.trim();
      }
      await crmApi.updateStaffUser(editingUser.id, payload);
      setEditingUser(null);
      setNotice({ type: 'ok', text: 'اطلاعات و سطح دسترسی کارمند با موفقیت بروزرسانی شد.' });
      await onRefresh();
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'خطا در بروزرسانی کارمند' });
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleUserActive = async (id: string, isActive: boolean) => {
    setBusyId(id);
    try {
      await crmApi.updateStaffUser(id, { isActive: !isActive });
      setNotice({ type: 'ok', text: !isActive ? 'کاربر فعال شد.' : 'کاربر غیرفعال و نشست‌هایش لغو شد.' });
      await onRefresh();
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'خطا در تغییر وضعیت کاربر' });
    } finally {
      setBusyId(null);
    }
  };

  // Role Permission Matrix handlers
  const openCreateRoleModal = () => {
    setEditingRoleId(null);
    setRoleName('');
    setRoleCode('');
    setRoleDescription('');
    setRoleDefaultScope('own');
    setRoleMaxDiscount(5);
    setRoleMaxDealAmount(500_000_000);
    setRoleCanApprovePayment(false);
    setRoleCanIssueFinalInvoice(false);
    setRoleCanOverrideCredit(false);
    const defaultPerms: Record<string, string[]> = {};
    CRM_MODULES_LIST.forEach((m) => {
      defaultPerms[m.key] = ['view'];
    });
    setRolePermissions(defaultPerms);
    setShowRoleModal(true);
  };

  const openEditRoleModal = (r: any) => {
    setEditingRoleId(r.id);
    setRoleName(r.name || '');
    setRoleCode(r.code || '');
    setRoleDescription(r.description || '');
    setRoleDefaultScope(r.defaultDataScope || 'own');
    setRoleMaxDiscount(r.defaultCommercialLimits?.maxDiscountPercent ?? 5);
    setRoleMaxDealAmount(r.defaultCommercialLimits?.maxDealAmount ?? 500_000_000);
    setRoleCanApprovePayment(Boolean(r.defaultCommercialLimits?.canApprovePayment));
    setRoleCanIssueFinalInvoice(Boolean(r.defaultCommercialLimits?.canIssueFinalInvoice));
    setRoleCanOverrideCredit(Boolean(r.defaultCommercialLimits?.canOverrideCreditLimit));
    const clonedPerms: Record<string, string[]> = {};
    CRM_MODULES_LIST.forEach((m) => {
      clonedPerms[m.key] = Array.isArray(r.permissions?.[m.key]) ? [...r.permissions[m.key]] : [];
    });
    setRolePermissions(clonedPerms);
    setShowRoleModal(true);
  };

  const toggleRolePermission = (moduleKey: string, actionKey: string) => {
    setRolePermissions((prev) => {
      const current = prev[moduleKey] || [];
      const exists = current.includes(actionKey);
      return {
        ...prev,
        [moduleKey]: exists ? current.filter((a) => a !== actionKey) : [...current, actionKey],
      };
    });
  };

  const toggleAllActionsForModule = (moduleKey: string) => {
    setRolePermissions((prev) => {
      const current = prev[moduleKey] || [];
      const allSelected = current.length === CRM_ACTIONS_LIST.length;
      return {
        ...prev,
        [moduleKey]: allSelected ? [] : CRM_ACTIONS_LIST.map((a) => a.key),
      };
    });
  };

  const handleSaveRole = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    const commercialPayload = {
      maxDiscountPercent: Number(roleMaxDiscount) || 0,
      maxDealAmount: Number(roleMaxDealAmount) || 0,
      maxCreditOverrideAmount: roleCanOverrideCredit ? 500_000_000 : 0,
      canEditBasePrice: Object.values(rolePermissions).some((acts) => Array.isArray(acts) && acts.includes('edit_price')),
      canApproveProforma: Object.values(rolePermissions).some((acts) => Array.isArray(acts) && acts.includes('approve')),
      canApprovePayment: roleCanApprovePayment,
      canIssueFinalInvoice: roleCanIssueFinalInvoice,
      canApproveWarehouseDispatch: (rolePermissions.warehouse || []).includes('warehouse_dispatch'),
      canOverrideCreditLimit: roleCanOverrideCredit,
    };
    try {
      if (editingRoleId) {
        await crmApi.updateRole(editingRoleId, {
          name: roleName.trim(),
          description: roleDescription.trim(),
          defaultDataScope: roleDefaultScope,
          defaultCommercialLimits: commercialPayload,
          permissions: rolePermissions,
        });
        setNotice({ type: 'ok', text: `نقش «${roleName}» و جدول دسترسی‌های آن بروزرسانی شد.` });
      } else {
        await crmApi.createRole({
          name: roleName.trim(),
          code: roleCode.trim() || `custom_${Date.now().toString(36)}`,
          description: roleDescription.trim() || 'نقش سفارشی تعریف‌شده توسط مدیر اصلی',
          defaultDataScope: roleDefaultScope,
          defaultCommercialLimits: commercialPayload,
          permissions: rolePermissions,
        });
        setNotice({ type: 'ok', text: `نقش سفارشی جدید «${roleName}» با موفقیت ساخته شد.` });
      }
      setShowRoleModal(false);
      await onRefresh();
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'خطا در ذخیره نقش' });
    }
  };

  const handleDeleteCustomRole = async (roleIdToDelete: string, name: string) => {
    setBusyId(roleIdToDelete);
    try {
      await crmApi.deleteRole(roleIdToDelete);
      setNotice({ type: 'ok', text: `نقش سفارشی «${name}» حذف شد.` });
      await onRefresh();
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'خطا در حذف نقش' });
    } finally {
      setBusyId(null);
    }
  };

  // Daily Tasks handlers
  const handleCreateDailyTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTaskTitle.trim() || !newTaskAssigneeId) return;
    const assignee = staffUsers.find((u) => u.id === newTaskAssigneeId);
    const linkedContact = contacts.find((c) => c.id === newTaskEntityId);
    try {
      await crmApi.createDailyTask({
        title: newTaskTitle.trim(),
        description: newTaskDesc.trim() || undefined,
        assignedToUserId: newTaskAssigneeId,
        assignedToName: assignee?.fullName || 'کارشناس',
        dueDate: newTaskDueDate || getTodayJalaliString(),
        priority: newTaskPriority,
        relatedEntityType: linkedContact ? 'contact' : undefined,
        relatedEntityId: linkedContact?.id,
        relatedEntityTitle: linkedContact
          ? `${linkedContact.name} (${linkedContact.companyName || linkedContact.customerCode || ''})`
          : undefined,
        contactId: linkedContact?.id,
        contactName: linkedContact?.name,
        dueDateJalali: newTaskDueDate || getTodayJalaliString(),
      });
      setShowTaskModal(false);
      setNewTaskTitle('');
      setNewTaskDesc('');
      setNewTaskEntityId('');
      setNotice({ type: 'ok', text: `وظیفه روزانه برای «${assignee?.fullName || ''}» ثبت و اعلان ارسال شد.` });
      await onRefresh();
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'خطا در ثبت وظیفه روزانه' });
    }
  };

  const handleUpdateTaskStatus = async (task: DailyTaskItem, nextStatus: DailyTaskItem['status'], report?: string) => {
    setBusyId(task.id);
    try {
      await crmApi.updateDailyTask(task.id, {
        status: nextStatus,
        ...(report !== undefined ? { completionReport: report } : {}),
      });
      setReportingTask(null);
      setCompletionReportText('');
      setNotice({
        type: 'ok',
        text: nextStatus === 'completed' ? 'وظیفه تکمیل شد و گزارش انجام کار ثبت گردید.' : 'وضعیت وظیفه بروزرسانی شد.',
      });
      await onRefresh();
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'خطا در بروزرسانی وظیفه' });
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteDailyTask = async (taskId: string) => {
    setBusyId(taskId);
    try {
      await crmApi.deleteDailyTask(taskId);
      setNotice({ type: 'ok', text: 'وظیفه روزانه حذف شد.' });
      await onRefresh();
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'خطا در حذف وظیفه' });
    } finally {
      setBusyId(null);
    }
  };

  const handleImportDailyTasksExcel = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const workbook = await parseExcelOrCsvFile(file);
      const sheet = workbook.sheets[0];
      let createdCount = 0;
      if (sheet) {
        for (const cells of sheet.rows) {
          const row: Record<string, string> = {};
          sheet.headers.forEach((h, idx) => {
            row[h] = cells[idx] || '';
          });
          const title = String(row['عنوان وظیفه'] || row['title'] || cells[0] || '').trim();
          if (!title) continue;
          const assigneeName = String(row['مسئول انجام'] || row['assignedToName'] || cells[2] || '').trim();
          const matchedUser =
            staffUsers.find((u) => u.fullName === assigneeName || u.username === assigneeName) ||
            staffUsers[0];
          const priorityLabel = String(row['اولویت'] || '');
          const priority: DailyTaskItem['priority'] =
            priorityLabel.includes('فوری')
              ? 'urgent'
              : priorityLabel.includes('بالا')
              ? 'high'
              : priorityLabel.includes('پایین')
              ? 'low'
              : 'normal';
          await crmApi.createDailyTask({
            title,
            description: String(row['شرح وظیفه'] || row['description'] || '').trim() || undefined,
            assignedToUserId: matchedUser?.id || session.user.id,
            assignedToName: matchedUser?.fullName || assigneeName || session.user.fullName,
            dueDate: String(row['سررسید'] || row['مهلت انجام (شمسی)'] || getTodayJalaliString()),
            priority,
            relatedEntityTitle: String(row['پرونده مرتبط'] || row['مشتری مرتبط'] || '').trim() || undefined,
          });
          createdCount++;
        }
      }
      setNotice({
        type: 'ok',
        text: `${toPersianDigits(createdCount)} وظیفه روزانه از فایل اکسل با موفقیت وارد و به کارکنان ارجاع شد.`,
      });
      await onRefresh();
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'خطا در ایمپورت اکسل وظایف' });
    } finally {
      if (taskExcelInputRef.current) taskExcelInputRef.current.value = '';
    }
  };

  const handleDecideApproval = async (id: string, decision: 'approved' | 'rejected') => {
    setBusyId(id);
    try {
      await crmApi.decideApproval(id, decision);
      setNotice({ type: 'ok', text: decision === 'approved' ? 'درخواست تایید شد.' : 'درخواست رد شد.' });
      await onRefresh();
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'خطا در ثبت تصمیم' });
    } finally {
      setBusyId(null);
    }
  };

  const handleRevokeSession = async (id: string) => {
    setBusyId(id);
    try {
      await crmApi.revokeSession(id);
      setSessions((prev) => prev.filter((s) => s.id !== id));
      setNotice({ type: 'ok', text: 'نشست کاربری لغو شد.' });
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'خطا در لغو نشست' });
    } finally {
      setBusyId(null);
    }
  };

  const filteredTasks = dailyTasks.filter((t) => {
    if (taskFilterAssignee !== 'all' && t.assignedToUserId !== taskFilterAssignee) return false;
    if (taskFilterStatus !== 'all' && t.status !== taskFilterStatus) return false;
    return true;
  });

  return (
    <div className="p-4 sm:p-6 space-y-4 max-w-[1600px] mx-auto" dir="rtl">
      <div className="bg-white border border-crm-g200 rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <h1 className="text-base sm:text-lg font-bold text-crm-g900 flex items-center gap-2">
            <Shield className="w-5 h-5 text-crm-brand-hover" />
            <span>مدیریت کارکنان، نقش‌های سفارشی، وظایف روزانه و امنیت</span>
          </h1>
          <p className="text-xs text-crm-g500 mt-0.5">
            ثبت کارکنان واقعی، ساخت نقش با نام دلخواه و تیک‌زدن تک‌تک مجوزها، میز ارجاع وظایف روزانه به کارکنان و تاریخچه ممیزی
          </p>
        </div>
        <div className="flex items-center gap-1.5 flex-wrap">
          {[
            { id: 'users', label: 'کارکنان', icon: Users, count: staffUsers.length },
            {
              id: 'daily_tasks',
              label: 'وظایف روزانه کارکنان',
              icon: ClipboardList,
              count: dailyTasks.filter((t) => t.status !== 'completed').length,
            },
            { id: 'roles', label: 'نقش‌ها و ماتریس مجوزها', icon: Shield, count: roles.length },
            {
              id: 'approvals',
              label: 'تاییدیه‌ها',
              icon: ShieldAlert,
              count: approvals.filter((a: any) => a.status === 'pending').length,
            },
            { id: 'security', label: 'نشست‌ها و ممیزی', icon: KeyRound, count: auditLogs.length },
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id as any)}
                className={`px-3 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
                  tab === t.id
                    ? 'bg-[#2E2F33] text-white'
                    : 'bg-crm-g100 text-crm-g700 hover:bg-crm-g200'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
                <span className="text-[11px] opacity-80">({toPersianDigits(t.count)})</span>
              </button>
            );
          })}
        </div>
      </div>

      {notice && (
        <div
          className={`rounded-lg px-4 py-2.5 text-xs flex items-center justify-between border ${
            notice.type === 'ok'
              ? 'bg-crm-success-soft border-crm-success-soft text-crm-success'
              : 'bg-crm-danger-soft border-crm-danger-soft text-crm-danger'
          }`}
        >
          <span className="flex items-center gap-2">
            {notice.type === 'ok' ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
            {notice.text}
          </span>
          <button type="button" onClick={() => setNotice(null)} className="font-bold cursor-pointer">
            بستن
          </button>
        </div>
      )}

      {/* TAB 1: USERS */}
      {tab === 'users' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between bg-crm-g50 border border-crm-g200 rounded-xl px-4 py-2.5 text-xs text-crm-g600">
            <span>
              تمام نام‌های لیست کارشناسان در معاملات، پیش‌فاکتورها، فعالیت‌ها و گزارش‌ها مستقیماً از لیست کارکنان فعال زیر تغذیه می‌شوند.
            </span>
            {isManagerOrAdmin && (
              <button
                type="button"
                onClick={() => setShowCreateUser(true)}
                className="px-3.5 py-2 bg-[#E56B1E] hover:bg-[#CC5C15] text-white text-xs font-bold rounded-lg flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                <Plus className="w-4 h-4" />
                <span>افزودن کارمند جدید</span>
              </button>
            )}
          </div>

          <div className="bg-white border border-crm-g200 rounded-xl overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead className="bg-crm-g50 border-b border-crm-g200 text-crm-g600">
                <tr>
                  <th className="py-3 px-3">نام و نام کاربری</th>
                  <th className="py-3 px-3">نقش و واحد سازمانی</th>
                  <th className="py-3 px-3">محدوده مشاهده داده</th>
                  <th className="py-3 px-3">سقف تخفیف / اختیارات تجاری</th>
                  <th className="py-3 px-3">وظایف باز</th>
                  <th className="py-3 px-3">وضعیت</th>
                  <th className="py-3 px-3">عملیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-crm-g100">
                {staffUsers.map((u) => {
                  const uRoles = roles
                    .filter((r: any) => (u.roleIds || []).includes(r.id))
                    .map((r: any) => r.name)
                    .join('، ');
                  const dept = departments.find((d: any) => d.id === u.departmentId)?.name;
                  const openTasksCount = dailyTasks.filter(
                    (t) => t.assignedToUserId === u.id && t.status !== 'completed'
                  ).length;
                  return (
                    <tr key={u.id} className="hover:bg-crm-g50/70">
                      <td className="py-3 px-3">
                        <div className="font-bold text-crm-g900">{u.fullName}</div>
                        <div className="text-[11px] font-mono text-crm-g500">
                          {u.username || u.email || '—'}
                        </div>
                      </td>
                      <td className="py-3 px-3">
                        <div className="font-semibold text-crm-g800">{uRoles || '—'}</div>
                        <div className="text-[11px] text-crm-g500">
                          {u.jobTitle ? `${u.jobTitle} · ` : ''}
                          {dept || '—'}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-[11px] text-crm-g700">
                        {u.dataScope === 'all'
                          ? 'کل سازمان'
                          : u.dataScope === 'department'
                          ? 'واحد سازمانی'
                          : u.dataScope === 'assigned'
                          ? 'پرونده‌های ارجاع‌شده'
                          : 'فقط پرونده‌های خودش'}
                      </td>
                      <td className="py-3 px-3 text-[11px] text-crm-g600">
                        {u.commercialLimits ? (
                          <div className="space-y-0.5">
                            <div>
                              حداکثر تخفیف: {toPersianDigits(u.commercialLimits.maxDiscountPercent)}٪
                            </div>
                            <div>
                              سقف مبلغ:{' '}
                              {u.commercialLimits.maxDealAmount > 0
                                ? formatPersianNumber(u.commercialLimits.maxDealAmount)
                                : 'نامحدود'}
                            </div>
                          </div>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="py-3 px-3">
                        <button
                          type="button"
                          onClick={() => {
                            setTaskFilterAssignee(u.id);
                            setTab('daily_tasks');
                          }}
                          className="text-[11px] font-semibold text-crm-brand-hover hover:underline cursor-pointer tabular-nums"
                        >
                          {toPersianDigits(openTasksCount)} وظیفه باز
                        </button>
                      </td>
                      <td className="py-3 px-3">
                        <span
                          className={`px-2 py-0.5 rounded text-[11px] font-semibold border ${
                            u.isActive
                              ? 'bg-crm-success-soft text-crm-success border-crm-success-soft'
                              : 'bg-crm-g100 text-crm-g500 border-crm-g200'
                          }`}
                        >
                          {u.isActive ? 'فعال' : 'غیرفعال'}
                        </span>
                      </td>
                      <td className="py-3 px-3">
                        {isManagerOrAdmin && (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditUserModal(u)}
                              className="px-2.5 py-1 border border-crm-g200 hover:bg-crm-g50 rounded text-[11px] font-semibold flex items-center gap-1 cursor-pointer text-crm-g700"
                            >
                              <Edit3 className="w-3 h-3" />
                              <span>ویرایش / رمز</span>
                            </button>
                            {!u.isPrimaryAdmin && (
                              <button
                                type="button"
                                disabled={busyId === u.id}
                                onClick={() => handleToggleUserActive(u.id, u.isActive)}
                                className="px-2.5 py-1 border border-crm-g200 hover:bg-crm-g50 rounded text-[11px] font-semibold cursor-pointer text-crm-g700"
                              >
                                {u.isActive ? 'غیرفعال‌سازی' : 'فعال‌سازی'}
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: DAILY STAFF TASKS BOARD */}
      {tab === 'daily_tasks' && (
        <div className="space-y-4">
          <div className="bg-white border border-crm-g200 rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex items-center gap-2 flex-wrap">
              <select
                value={taskFilterAssignee}
                onChange={(e) => setTaskFilterAssignee(e.target.value)}
                className="px-3 py-2 border border-crm-g200 rounded-lg text-xs bg-white font-semibold text-crm-g700"
              >
                <option value="all">همه کارکنان ({toPersianDigits(dailyTasks.length)})</option>
                {staffUsers.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.fullName}
                  </option>
                ))}
              </select>
              <select
                value={taskFilterStatus}
                onChange={(e) => setTaskFilterStatus(e.target.value)}
                className="px-3 py-2 border border-crm-g200 rounded-lg text-xs bg-white font-semibold text-crm-g700"
              >
                <option value="all">همه وضعیت‌ها</option>
                <option value="todo">در انتظار انجام</option>
                <option value="in_progress">در حال انجام</option>
                <option value="completed">انجام شده</option>
                <option value="blocked">متوقف / نیازمند بررسی</option>
              </select>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <input
                type="file"
                ref={taskExcelInputRef}
                accept=".xlsx,.xls,.csv"
                onChange={handleImportDailyTasksExcel}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => downloadSampleDailyTasksTemplate()}
                className="px-3 py-2 border border-crm-g200 hover:bg-crm-g50 text-crm-g700 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5 text-crm-g500" />
                <span>فایل نمونه اکسل</span>
              </button>
              <button
                type="button"
                onClick={() => taskExcelInputRef.current?.click()}
                className="px-3 py-2 border border-crm-g200 hover:bg-crm-g50 text-crm-g700 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5 text-crm-brand-hover" />
                <span>ورود اکسل وظایف</span>
              </button>
              <button
                type="button"
                onClick={() => exportDailyTasksToExcel(filteredTasks)}
                className="px-3 py-2 border border-crm-g200 hover:bg-crm-g50 text-crm-g700 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-crm-success" />
                <span>خروجی اکسل وظایف</span>
              </button>
              <button
                type="button"
                onClick={() => setShowTaskModal(true)}
                className="px-3.5 py-2 bg-[#E56B1E] hover:bg-[#CC5C15] text-white rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>تعریف و ارجاع وظیفه روزانه</span>
              </button>
            </div>
          </div>

          <div className="bg-white border border-crm-g200 rounded-xl overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead className="bg-crm-g50 border-b border-crm-g200 text-crm-g600">
                <tr>
                  <th className="py-3 px-3">عنوان و شرح وظیفه</th>
                  <th className="py-3 px-3">مسئول انجام</th>
                  <th className="py-3 px-3">ارجاع‌دهنده</th>
                  <th className="py-3 px-3">سررسید و اولویت</th>
                  <th className="py-3 px-3">وضعیت</th>
                  <th className="py-3 px-3">گزارش انجام کار</th>
                  <th className="py-3 px-3">عملیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-crm-g100">
                {filteredTasks.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-12 text-center text-crm-g400">
                      هنوز وظیفه روزانه‌ای در این فیلتر ثبت نشده است. با دکمه «تعریف و ارجاع وظیفه روزانه» کار امروز کارکنان را ثبت کنید.
                    </td>
                  </tr>
                ) : (
                  filteredTasks.map((t) => {
                    const priorityBadge =
                      t.priority === 'urgent'
                        ? { label: 'فوری', cls: 'text-crm-danger bg-crm-danger-soft border-crm-danger-soft' }
                        : t.priority === 'high'
                        ? { label: 'بالا', cls: 'text-crm-warning bg-crm-warning-soft border-crm-warning-soft' }
                        : t.priority === 'low'
                        ? { label: 'پایین', cls: 'text-crm-g600 bg-crm-g50 border-crm-g200' }
                        : { label: 'متوسط', cls: 'text-crm-info bg-crm-info-soft border-crm-info-soft' };

                    const statusBadge =
                      t.status === 'completed'
                        ? { label: 'انجام شده', cls: 'bg-crm-success-soft text-crm-success border-crm-success-soft' }
                        : t.status === 'in_progress'
                        ? { label: 'در حال انجام', cls: 'bg-crm-info-soft text-crm-info border-crm-info-soft' }
                        : t.status === 'blocked'
                        ? { label: 'متوقف', cls: 'bg-crm-danger-soft text-crm-danger border-crm-danger-soft' }
                        : { label: 'در انتظار انجام', cls: 'bg-crm-warning-soft text-crm-warning border-crm-warning-soft' };

                    return (
                      <tr key={t.id} className="hover:bg-crm-g50/70">
                        <td className="py-3 px-3 max-w-xs">
                          <div className="font-bold text-crm-g900">{t.title}</div>
                          {t.description && (
                            <div className="text-[11px] text-crm-g500 mt-0.5 leading-relaxed">
                              {t.description}
                            </div>
                          )}
                          {(t.relatedEntityTitle || t.contactName || t.dealTitle) && (
                            <div className="text-[11px] text-crm-brand-hover mt-0.5 font-medium">
                              مرتبط با: {t.relatedEntityTitle || t.contactName || t.dealTitle}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3 font-semibold text-crm-g800">{t.assignedToName}</td>
                        <td className="py-3 px-3 text-crm-g600">{t.assignedByName}</td>
                        <td className="py-3 px-3">
                          <div className="font-semibold text-crm-g800 tabular-nums">
                            {toPersianDigits(t.dueDate || t.dueDateJalali || '-')}
                          </div>
                          <span
                            className={`inline-block mt-1 px-2 py-0.5 rounded text-[10px] font-semibold border ${priorityBadge.cls}`}
                          >
                            اولویت {priorityBadge.label}
                          </span>
                        </td>
                        <td className="py-3 px-3">
                          <span className={`px-2 py-0.5 rounded text-[11px] font-semibold border ${statusBadge.cls}`}>
                            {statusBadge.label}
                          </span>
                        </td>
                        <td className="py-3 px-3 max-w-xs">
                          {t.completionReport ? (
                            <div className="text-[11px] text-crm-g700 bg-crm-g50 border border-crm-g200 rounded p-2">
                              {t.completionReport}
                            </div>
                          ) : (
                            <span className="text-crm-g400 text-[11px]">گزارشی ثبت نشده</span>
                          )}
                        </td>
                        <td className="py-3 px-3">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {t.status !== 'in_progress' && t.status !== 'completed' && (
                              <button
                                type="button"
                                disabled={busyId === t.id}
                                onClick={() => handleUpdateTaskStatus(t, 'in_progress')}
                                className="px-2 py-1 border border-crm-info-soft bg-crm-info-soft text-crm-info rounded text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                              >
                                <Clock className="w-3 h-3" /> شروع
                              </button>
                            )}
                            {t.status !== 'completed' && (
                              <button
                                type="button"
                                disabled={busyId === t.id}
                                onClick={() => {
                                  setReportingTask(t);
                                  setCompletionReportText(t.completionReport || '');
                                }}
                                className="px-2.5 py-1 bg-crm-success hover:bg-crm-success text-white rounded text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                              >
                                <Check className="w-3 h-3" /> ثبت انجام کار
                              </button>
                            )}
                            {isManagerOrAdmin && (
                              <button
                                type="button"
                                disabled={busyId === t.id}
                                onClick={() => handleDeleteDailyTask(t.id)}
                                className="p-1 text-crm-g400 hover:text-crm-danger cursor-pointer"
                                title="حذف وظیفه"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: ROLES & CUSTOM PERMISSION MATRIX */}
      {tab === 'roles' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between bg-crm-g50 border border-crm-g200 rounded-xl px-4 py-2.5 text-xs text-crm-g600">
            <span>
              مدیر اصلی می‌تواند نقش جدید با نام دلخواه بسازد یا مجوزهای هر نقش را روی تمام ۲۲ بخش CRM به صورت تکی تیک بزند.
            </span>
            {session.effective.isSuperAdmin && (
              <button
                type="button"
                onClick={openCreateRoleModal}
                className="px-3.5 py-2 bg-[#E56B1E] hover:bg-[#CC5C15] text-white text-xs font-bold rounded-lg flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                <Plus className="w-4 h-4" />
                <span>ساخت نقش سفارشی جدید</span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {roles.map((r: any) => {
              const activeModuleCount = Object.values(r.permissions || {}).filter(
                (arr: any) => Array.isArray(arr) && arr.length > 0
              ).length;
              return (
                <div
                  key={r.id}
                  className="bg-white border border-crm-g200 rounded-xl p-4 flex flex-col justify-between space-y-3 text-xs"
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="font-bold text-crm-g900 text-sm">{r.name}</div>
                      <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-crm-g100 text-crm-g600">
                        {r.isSystemRole ? 'سیستمی' : 'سفارشی'} · {r.code}
                      </span>
                    </div>
                    <p className="text-crm-g600 leading-relaxed">{r.description}</p>
                    <div className="pt-2 border-t border-crm-g100 text-[11px] text-crm-g500 space-y-1">
                      <div>
                        بخش‌های دارای دسترسی: {toPersianDigits(activeModuleCount)} از{' '}
                        {toPersianDigits(CRM_MODULES_LIST.length)} ماژول
                      </div>
                      <div>محدوده پیش‌فرض داده: {r.defaultDataScope}</div>
                      <div>
                        حداکثر تخفیف مجاز:{' '}
                        {toPersianDigits(r.defaultCommercialLimits?.maxDiscountPercent ?? 0)}٪
                      </div>
                      <div>
                        تایید پرداخت:{' '}
                        {r.defaultCommercialLimits?.canApprovePayment ? 'مجاز' : 'غیرمجاز'} · صدور فاکتور
                        نهایی: {r.defaultCommercialLimits?.canIssueFinalInvoice ? 'مجاز' : 'غیرمجاز'}
                      </div>
                    </div>
                  </div>

                  {session.effective.isSuperAdmin && (
                    <div className="pt-2 border-t border-crm-g100 flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => openEditRoleModal(r)}
                        className="px-3 py-1.5 bg-crm-g100 hover:bg-crm-g200 text-crm-g800 rounded-lg font-semibold flex items-center gap-1.5 cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5 text-crm-brand-hover" />
                        <span>ویرایش نام و ماتریس مجوزها</span>
                      </button>
                      {!r.isSystemRole && (
                        <button
                          type="button"
                          disabled={busyId === r.id}
                          onClick={() => handleDeleteCustomRole(r.id, r.name)}
                          className="p-1.5 text-crm-danger hover:bg-crm-danger-soft rounded-lg cursor-pointer"
                          title="حذف نقش سفارشی"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 4: APPROVALS */}
      {tab === 'approvals' && (
        <div className="bg-white border border-crm-g200 rounded-xl overflow-x-auto">
          <table className="w-full text-right text-xs">
            <thead className="bg-crm-g50 border-b border-crm-g200 text-crm-g600">
              <tr>
                <th className="py-3 px-3">موضوع</th>
                <th className="py-3 px-3">شرح و دلیل درخواست</th>
                <th className="py-3 px-3">درخواست‌کننده</th>
                <th className="py-3 px-3">وضعیت</th>
                <th className="py-3 px-3">اقدام مدیر</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-crm-g100">
              {approvals.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-crm-g400">
                    درخواست تاییدی ثبت نشده است.
                  </td>
                </tr>
              ) : (
                approvals.map((a: any) => (
                  <tr key={a.id}>
                    <td className="py-3 px-3 font-bold text-crm-g900">{a.entityTitle}</td>
                    <td className="py-3 px-3 text-crm-g700">{a.reason}</td>
                    <td className="py-3 px-3">{a.requestedByName}</td>
                    <td className="py-3 px-3">{a.status}</td>
                    <td className="py-3 px-3">
                      {a.status === 'pending' ? (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busyId === a.id}
                            onClick={() => handleDecideApproval(a.id, 'approved')}
                            className="px-2.5 py-1 bg-crm-success text-white rounded text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" /> تایید
                          </button>
                          <button
                            type="button"
                            disabled={busyId === a.id}
                            onClick={() => handleDecideApproval(a.id, 'rejected')}
                            className="px-2.5 py-1 bg-crm-danger-soft text-crm-danger border border-crm-danger-soft rounded text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                          >
                            <XCircle className="w-3.5 h-3.5" /> رد
                          </button>
                        </div>
                      ) : (
                        <span className="text-[11px] text-crm-g500">{a.decisionByName || '—'}</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB 5: SESSIONS & SECURITY AUDIT LOGS */}
      {tab === 'security' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="bg-white border border-crm-g200 rounded-xl p-4 space-y-3 text-xs">
            <h2 className="text-sm font-bold text-crm-g800">نشست‌های فعال</h2>
            {sessions.length === 0 ? (
              <div className="text-crm-g400 py-6 text-center">نشست فعالی یافت نشد.</div>
            ) : (
              <div className="divide-y divide-crm-g100">
                {sessions.map((s) => (
                  <div key={s.id} className="py-2.5 flex items-center justify-between gap-2">
                    <div>
                      <div className="font-bold text-crm-g800">
                        {s.userName || s.userId}{' '}
                        {s.isCurrent && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-crm-brand-soft text-crm-brand-hover border border-crm-brand-line">
                            نشست فعلی
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-crm-g500 font-mono">
                        IP: {s.ipAddress || '—'}
                      </div>
                    </div>
                    {!s.isCurrent && (
                      <button
                        type="button"
                        disabled={busyId === s.id}
                        onClick={() => handleRevokeSession(s.id)}
                        className="px-2.5 py-1 text-crm-danger bg-crm-danger-soft border border-crm-danger-soft rounded text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        لغو نشست
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white border border-crm-g200 rounded-xl p-4 space-y-3 text-xs">
            <h2 className="text-sm font-bold text-crm-g800">گزارش ممیزی امنیتی و دسترسی‌ها</h2>
            <div className="max-h-96 overflow-y-auto divide-y divide-crm-g100">
              {auditLogs.length === 0 ? (
                <div className="text-crm-g400 py-6 text-center">رکوردی ثبت نشده است.</div>
              ) : (
                auditLogs.slice(0, 40).map((log: any) => (
                  <div key={log.id} className="py-2 flex items-start justify-between gap-2">
                    <div>
                      <div className="font-semibold text-crm-g800">
                        {log.userName} — <span className="font-mono text-[11px]">{log.action}</span>
                      </div>
                      <div className="text-[11px] text-crm-g500">
                        {log.details || log.reason || log.module}
                      </div>
                    </div>
                    <span
                      className={`text-[10px] px-1.5 py-0.5 rounded font-semibold ${
                        log.status === 'success'
                          ? 'bg-crm-success-soft text-crm-success'
                          : 'bg-crm-danger-soft text-crm-danger'
                      }`}
                    >
                      {log.status}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Create Staff User Modal */}
      {showCreateUser && (
        <div className="fixed inset-0 bg-crm-g900/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-crm-g200 w-full max-w-lg overflow-hidden">
            <div className="px-4 py-3 bg-[#2E2F33] text-white flex justify-between items-center">
              <span className="text-sm font-bold">ایجاد حساب کارمند جدید</span>
              <button type="button" onClick={() => setShowCreateUser(false)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateUser} className="p-4 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  required
                  placeholder="نام و نام خانوادگی *"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="px-3 py-2 border border-crm-g300 rounded-lg"
                />
                <input
                  type="text"
                  placeholder="سمت شغلی (مثلاً کارشناس فروش)"
                  value={jobTitle}
                  onChange={(e) => setJobTitle(e.target.value)}
                  className="px-3 py-2 border border-crm-g300 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  dir="ltr"
                  required
                  placeholder="username *"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="px-3 py-2 border border-crm-g300 rounded-lg text-left font-mono"
                />
                <input
                  type="email"
                  dir="ltr"
                  placeholder="email@sanatpish.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="px-3 py-2 border border-crm-g300 rounded-lg text-left font-mono"
                />
              </div>
              <input
                type="password"
                dir="ltr"
                required
                minLength={8}
                placeholder="رمز عبور اولیه (حداقل ۸ کاراکتر) *"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full px-3 py-2 border border-crm-g300 rounded-lg text-left"
              />
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-semibold mb-1">نقش سازمانی</label>
                  <select
                    value={roleId}
                    onChange={(e) => setRoleId(e.target.value)}
                    className="w-full px-3 py-2 border border-crm-g300 rounded-lg bg-white"
                  >
                    {roles.map((r: any) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold mb-1">واحد سازمانی</label>
                  <select
                    value={departmentId}
                    onChange={(e) => setDepartmentId(e.target.value)}
                    className="w-full px-3 py-2 border border-crm-g300 rounded-lg bg-white"
                  >
                    {departments.map((d: any) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block font-semibold mb-1">محدوده داده</label>
                  <select
                    value={dataScope}
                    onChange={(e) => setDataScope(e.target.value as any)}
                    className="w-full px-2 py-2 border border-crm-g300 rounded-lg bg-white"
                  >
                    <option value="own">فقط خود کاربر</option>
                    <option value="assigned">ارجاع‌شده</option>
                    <option value="department">واحد سازمانی</option>
                    <option value="all">کل سازمان</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold mb-1">سقف تخفیف (%)</label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={maxDiscountPercent}
                    onChange={(e) => setMaxDiscountPercent(Number(e.target.value))}
                    className="w-full px-2 py-2 border border-crm-g300 rounded-lg tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">سقف مبلغ معامله</label>
                  <input
                    type="number"
                    min={0}
                    value={maxDealAmount}
                    onChange={(e) => setMaxDealAmount(Number(e.target.value))}
                    className="w-full px-2 py-2 border border-crm-g300 rounded-lg tabular-nums"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateUser(false)}
                  className="px-3 py-2 border border-crm-g300 rounded-lg cursor-pointer"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-[#E56B1E] text-white font-bold rounded-lg cursor-pointer"
                >
                  ایجاد کارمند
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Staff User Modal */}
      {editingUser && (
        <div className="fixed inset-0 bg-crm-g900/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-crm-g200 w-full max-w-lg overflow-hidden">
            <div className="px-4 py-3 bg-[#2E2F33] text-white flex justify-between items-center">
              <span className="text-sm font-bold">ویرایش کارمند و دسترسی‌ها: {editingUser.fullName}</span>
              <button type="button" onClick={() => setEditingUser(null)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveEditedUser} className="p-4 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-semibold mb-1">نام و نام خانوادگی</label>
                  <input
                    type="text"
                    required
                    value={editFullName}
                    onChange={(e) => setEditFullName(e.target.value)}
                    className="w-full px-3 py-2 border border-crm-g300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">سمت شغلی</label>
                  <input
                    type="text"
                    value={editJobTitle}
                    onChange={(e) => setEditJobTitle(e.target.value)}
                    className="w-full px-3 py-2 border border-crm-g300 rounded-lg"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-semibold mb-1">نقش سازمانی</label>
                  <select
                    value={editRoleId}
                    onChange={(e) => setEditRoleId(e.target.value)}
                    className="w-full px-3 py-2 border border-crm-g300 rounded-lg bg-white"
                  >
                    {roles.map((r: any) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold mb-1">واحد سازمانی</label>
                  <select
                    value={editDepartmentId}
                    onChange={(e) => setEditDepartmentId(e.target.value)}
                    className="w-full px-3 py-2 border border-crm-g300 rounded-lg bg-white"
                  >
                    {departments.map((d: any) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block font-semibold mb-1">محدوده داده</label>
                  <select
                    value={editDataScope}
                    onChange={(e) => setEditDataScope(e.target.value as any)}
                    className="w-full px-2 py-2 border border-crm-g300 rounded-lg bg-white"
                  >
                    <option value="own">فقط خود کاربر</option>
                    <option value="assigned">ارجاع‌شده</option>
                    <option value="department">واحد سازمانی</option>
                    <option value="all">کل سازمان</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold mb-1">سقف تخفیف (%)</label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={editMaxDiscountPercent}
                    onChange={(e) => setEditMaxDiscountPercent(Number(e.target.value))}
                    className="w-full px-2 py-2 border border-crm-g300 rounded-lg tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">سقف مبلغ معامله</label>
                  <input
                    type="number"
                    min={0}
                    value={editMaxDealAmount}
                    onChange={(e) => setEditMaxDealAmount(Number(e.target.value))}
                    className="w-full px-2 py-2 border border-crm-g300 rounded-lg tabular-nums"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold mb-1">تغییر رمز عبور (اختیاری - در صورت نیاز وارد کنید)</label>
                <input
                  type="password"
                  dir="ltr"
                  minLength={8}
                  placeholder="رمز عبور جدید (حداقل ۸ کاراکتر)"
                  value={editNewPassword}
                  onChange={(e) => setEditNewPassword(e.target.value)}
                  className="w-full px-3 py-2 border border-crm-g300 rounded-lg text-left"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingUser(null)}
                  className="px-3 py-2 border border-crm-g300 rounded-lg cursor-pointer"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-[#E56B1E] text-white font-bold rounded-lg cursor-pointer"
                >
                  ذخیره تغییرات
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Custom Role & Permission Matrix Modal */}
      {showRoleModal && (
        <div className="fixed inset-0 bg-crm-g900/60 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-crm-g200 w-full max-w-5xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-4 py-3 bg-[#2E2F33] text-white flex justify-between items-center shrink-0">
              <span className="text-sm font-bold">
                {editingRoleId ? `ویرایش نقش و ماتریس مجوزها: ${roleName}` : 'ساخت نقش سفارشی جدید با مجوزهای دلخواه'}
              </span>
              <button type="button" onClick={() => setShowRoleModal(false)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveRole} className="p-4 space-y-4 text-xs overflow-y-auto flex-1">
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                <div>
                  <label className="block font-semibold mb-1">نام نقش سازمانی *</label>
                  <input
                    type="text"
                    required
                    placeholder="مثلاً: سرپرست فروش شهرستان"
                    value={roleName}
                    onChange={(e) => setRoleName(e.target.value)}
                    className="w-full px-3 py-2 border border-crm-g300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">کد سیستمی نقش (انگلیسی)</label>
                  <input
                    type="text"
                    dir="ltr"
                    disabled={Boolean(editingRoleId)}
                    placeholder="regional_sales_lead"
                    value={roleCode}
                    onChange={(e) => setRoleCode(e.target.value)}
                    className="w-full px-3 py-2 border border-crm-g300 rounded-lg text-left font-mono disabled:bg-crm-g100"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">محدوده پیش‌فرض مشاهده داده</label>
                  <select
                    value={roleDefaultScope}
                    onChange={(e) => setRoleDefaultScope(e.target.value as any)}
                    className="w-full px-3 py-2 border border-crm-g300 rounded-lg bg-white"
                  >
                    <option value="own">فقط رکوردهای خودش (own)</option>
                    <option value="assigned">ارجاع‌شده (assigned)</option>
                    <option value="department">واحد سازمانی (department)</option>
                    <option value="all">کل سازمان (all)</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold mb-1">شرح وظایف نقش</label>
                  <input
                    type="text"
                    placeholder="توضیح کوتاه درباره اختیارات این نقش"
                    value={roleDescription}
                    onChange={(e) => setRoleDescription(e.target.value)}
                    className="w-full px-3 py-2 border border-crm-g300 rounded-lg"
                  />
                </div>
              </div>

              <div className="bg-crm-g50 border border-crm-g200 rounded-lg p-3 grid grid-cols-1 md:grid-cols-5 gap-3 items-center">
                <div>
                  <label className="block font-semibold mb-1">سقف تخفیف مجاز (%)</label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={roleMaxDiscount}
                    onChange={(e) => setRoleMaxDiscount(Number(e.target.value))}
                    className="w-full px-2.5 py-1.5 border border-crm-g300 rounded-lg bg-white tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">سقف مبلغ معامله (ریال)</label>
                  <input
                    type="number"
                    min={0}
                    value={roleMaxDealAmount}
                    onChange={(e) => setRoleMaxDealAmount(Number(e.target.value))}
                    className="w-full px-2.5 py-1.5 border border-crm-g300 rounded-lg bg-white tabular-nums"
                  />
                </div>
                <label className="flex items-center gap-2 font-semibold text-crm-g700 cursor-pointer pt-4">
                  <input
                    type="checkbox"
                    checked={roleCanApprovePayment}
                    onChange={(e) => setRoleCanApprovePayment(e.target.checked)}
                    className="rounded text-crm-brand-hover"
                  />
                  <span>مجوز تایید پرداخت مالی</span>
                </label>
                <label className="flex items-center gap-2 font-semibold text-crm-g700 cursor-pointer pt-4">
                  <input
                    type="checkbox"
                    checked={roleCanIssueFinalInvoice}
                    onChange={(e) => setRoleCanIssueFinalInvoice(e.target.checked)}
                    className="rounded text-crm-brand-hover"
                  />
                  <span>مجوز صدور فاکتور نهایی</span>
                </label>
                <label className="flex items-center gap-2 font-semibold text-crm-g700 cursor-pointer pt-4">
                  <input
                    type="checkbox"
                    checked={roleCanOverrideCredit}
                    onChange={(e) => setRoleCanOverrideCredit(e.target.checked)}
                    className="rounded text-crm-brand-hover"
                  />
                  <span>مجوز عبور از سقف اعتبار</span>
                </label>
              </div>

              <div className="border border-crm-g200 rounded-xl overflow-x-auto">
                <table className="w-full text-right text-[11px]">
                  <thead className="bg-crm-g100 border-b border-crm-g200 text-crm-g700">
                    <tr>
                      <th className="py-2.5 px-3 sticky right-0 bg-crm-g100 z-10 min-w-[170px]">
                        ماژول / بخش CRM
                      </th>
                      <th className="py-2.5 px-2 text-center">همه</th>
                      {CRM_ACTIONS_LIST.map((act) => (
                        <th key={act.key} className="py-2.5 px-2 text-center whitespace-nowrap">
                          {act.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-crm-g100">
                    {CRM_MODULES_LIST.map((mod) => {
                      const activeActs = rolePermissions[mod.key] || [];
                      const isAllChecked = activeActs.length === CRM_ACTIONS_LIST.length;
                      return (
                        <tr key={mod.key} className="hover:bg-crm-g50">
                          <td className="py-2 px-3 font-bold text-crm-g800 sticky right-0 bg-white z-10 border-l border-crm-g100">
                            {mod.label}
                          </td>
                          <td className="py-2 px-2 text-center bg-crm-g50/60">
                            <input
                              type="checkbox"
                              checked={isAllChecked}
                              onChange={() => toggleAllActionsForModule(mod.key)}
                              className="cursor-pointer accent-[#E56B1E]"
                            />
                          </td>
                          {CRM_ACTIONS_LIST.map((act) => (
                            <td key={act.key} className="py-2 px-2 text-center">
                              <input
                                type="checkbox"
                                checked={activeActs.includes(act.key)}
                                onChange={() => toggleRolePermission(mod.key, act.key)}
                                className="cursor-pointer accent-[#E56B1E]"
                              />
                            </td>
                          ))}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="flex justify-end gap-2 pt-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowRoleModal(false)}
                  className="px-4 py-2 border border-crm-g300 rounded-lg cursor-pointer"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-[#E56B1E] hover:bg-[#CC5C15] text-white font-bold rounded-lg cursor-pointer"
                >
                  ذخیره نقش و جدول دسترسی‌ها
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Create Daily Task Modal */}
      {showTaskModal && (
        <div className="fixed inset-0 bg-crm-g900/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-crm-g200 w-full max-w-lg overflow-hidden">
            <div className="px-4 py-3 bg-[#2E2F33] text-white flex justify-between items-center">
              <span className="text-sm font-bold">تعریف و ارجاع وظیفه روزانه به کارمند</span>
              <button type="button" onClick={() => setShowTaskModal(false)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateDailyTask} className="p-4 space-y-3 text-xs">
              <div>
                <label className="block font-semibold mb-1">عنوان وظیفه روزانه *</label>
                <input
                  type="text"
                  required
                  placeholder="مثلاً: تماس با ۱۵ نماینده استان خراسان و ارسال لیست قیمت جدید"
                  value={newTaskTitle}
                  onChange={(e) => setNewTaskTitle(e.target.value)}
                  className="w-full px-3 py-2 border border-crm-g300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">شرح کامل و دستورالعمل انجام کار</label>
                <textarea
                  rows={3}
                  placeholder="جزئیات کار، هدف روزانه یا نکاتی که کارشناس باید در گزارش ثبت کند..."
                  value={newTaskDesc}
                  onChange={(e) => setNewTaskDesc(e.target.value)}
                  className="w-full px-3 py-2 border border-crm-g300 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block font-semibold mb-1">ارجاع به کارمند *</label>
                  <select
                    value={newTaskAssigneeId}
                    onChange={(e) => setNewTaskAssigneeId(e.target.value)}
                    className="w-full px-2.5 py-2 border border-crm-g300 rounded-lg bg-white"
                  >
                    {staffUsers.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.fullName}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold mb-1">تاریخ سررسید (شمسی)</label>
                  <input
                    type="text"
                    value={newTaskDueDate}
                    onChange={(e) => setNewTaskDueDate(e.target.value)}
                    className="w-full px-2.5 py-2 border border-crm-g300 rounded-lg tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">اولویت</label>
                  <select
                    value={newTaskPriority}
                    onChange={(e) => setNewTaskPriority(e.target.value as any)}
                    className="w-full px-2.5 py-2 border border-crm-g300 rounded-lg bg-white"
                  >
                    <option value="low">پایین</option>
                    <option value="medium">متوسط</option>
                    <option value="high">بالا</option>
                    <option value="urgent">فوری</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block font-semibold mb-1">مرتبط با پرونده مشتری (اختیاری)</label>
                <select
                  value={newTaskEntityId}
                  onChange={(e) => setNewTaskEntityId(e.target.value)}
                  className="w-full px-3 py-2 border border-crm-g300 rounded-lg bg-white"
                >
                  <option value="">— بدون ارتباط با مشتری خاص —</option>
                  {contacts.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.companyName || c.customerCode || '-'})
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowTaskModal(false)}
                  className="px-3 py-2 border border-crm-g300 rounded-lg cursor-pointer"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-[#E56B1E] text-white font-bold rounded-lg cursor-pointer"
                >
                  ثبت و ارسال به میز کار کارمند
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Task Completion Report Modal */}
      {reportingTask && (
        <div className="fixed inset-0 bg-crm-g900/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-crm-g200 w-full max-w-md overflow-hidden">
            <div className="px-4 py-3 bg-[#2E2F33] text-white flex justify-between items-center">
              <span className="text-sm font-bold">ثبت گزارش انجام وظیفه روزانه</span>
              <button type="button" onClick={() => setReportingTask(null)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3 text-xs">
              <div className="font-bold text-crm-g800">{reportingTask.title}</div>
              <div>
                <label className="block font-semibold mb-1">نتیجه و گزارش انجام کار:</label>
                <textarea
                  rows={4}
                  placeholder="توضیح دهید چه اقدامی انجام شد و نتیجه چه بود..."
                  value={completionReportText}
                  onChange={(e) => setCompletionReportText(e.target.value)}
                  className="w-full px-3 py-2 border border-crm-g300 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setReportingTask(null)}
                  className="px-3 py-2 border border-crm-g300 rounded-lg cursor-pointer"
                >
                  انصراف
                </button>
                <button
                  type="button"
                  onClick={() => handleUpdateTaskStatus(reportingTask, 'completed', completionReportText)}
                  className="px-4 py-2 bg-crm-success text-white font-bold rounded-lg cursor-pointer"
                >
                  تایید تکمیل و ارسال گزارش
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
