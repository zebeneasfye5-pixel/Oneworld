import React, { useState, useEffect } from 'react';
import {
  User,
  Phone,
  Lock,
  X,
  Camera,
  LogIn,
  UserPlus,
  KeyRound,
  AlertTriangle,
  Loader2,
  Eye,
  EyeOff,
  Edit3,
  CheckCircle2,
  Save,
  ShieldCheck,
  MessageSquareCode,
  ArrowLeft,
  RefreshCw,
  Globe
} from 'lucide-react';
import { getApiUrl } from '../config/env';
import { getStoredSessionToken } from '../services/authStorage';
import { APP_LANGUAGES, AppLanguage } from '../i18n/translations';

export interface UserProfile {
  phoneNumber: string; // Phone Number Only
  fullName: string;
  gender: string;
  age: number;
  nationality: string;
  address: string;
  idNumber: string;
  roleTitle: string;
  avatarUrl: string;
  verifiedAt: string;
  isGuest?: boolean;
}

interface StoredAccount {
  phoneNumber: string;
  passwordHash: string;
  profile: UserProfile;
}

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: UserProfile | null;
  onSaveProfile: (profile: UserProfile, sessionToken?: string) => void;
  onLogout?: () => void;
  canDismiss?: boolean;
  currentLang?: AppLanguage;
  onSelectLang?: (lang: AppLanguage) => void;
}

const DEFAULT_AVATAR =
  'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?auto=format&fit=crop&w=300&q=80';

export const AuthModal: React.FC<AuthModalProps> = ({
  isOpen,
  onClose,
  currentUser,
  onSaveProfile,
  onLogout,
  canDismiss = true,
  currentLang = 'am',
  onSelectLang
}) => {
  const isLoggedInUser = !!(currentUser && !currentUser.isGuest);

  const [authMode, setAuthMode] = useState<'edit' | 'signin' | 'signup'>(
    isLoggedInUser ? 'edit' : 'signup'
  );
  const [signupStep, setSignupStep] = useState<1 | 2>(1);
  const [identifier, setIdentifier] = useState(currentUser?.phoneNumber || '');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // SMS OTP verification state
  const [otpCode, setOtpCode] = useState('');
  const [resendCooldown, setResendCooldown] = useState(0);
  const [devOtpNotice, setDevOtpNotice] = useState<string | null>(null);
  const [otpProviderNotice, setOtpProviderNotice] = useState<string | null>(null);

  // Profile fields
  const [fullName, setFullName] = useState(currentUser?.fullName || '');
  const [gender, setGender] = useState(currentUser?.gender || 'ወንድ (Male)');
  const [age, setAge] = useState(currentUser?.age || 26);
  const [nationality, setNationality] = useState(currentUser?.nationality || 'ኢትዮጵያዊ (Ethiopian)');
  const [selectedLang, setSelectedLang] = useState<AppLanguage>(currentLang || 'am');
  const [address, setAddress] = useState(currentUser?.address || 'አዲስ አበባ፣ ኢትዮጵያ');
  const [roleTitle, setRoleTitle] = useState(currentUser?.roleTitle || 'የማህበረሰብ አባል (Community Member)');
  const [avatarUrl, setAvatarUrl] = useState(currentUser?.avatarUrl || DEFAULT_AVATAR);

  // Sync form state whenever modal opens or currentUser updates
  useEffect(() => {
    if (!isOpen) return;
    const hasAccount = !!(currentUser && !currentUser.isGuest);
    setAuthMode(hasAccount ? 'edit' : 'signup');
    setSignupStep(1);
    setOtpCode('');
    setResendCooldown(0);
    setDevOtpNotice(null);
    setOtpProviderNotice(null);
    setIdentifier(currentUser?.phoneNumber || '');
    setFullName(currentUser?.fullName || '');
    setGender(currentUser?.gender || 'ወንድ (Male)');
    setAge(currentUser?.age || 26);
    setNationality(currentUser?.nationality || 'ኢትዮጵያዊ (Ethiopian)');
    setSelectedLang(currentLang || 'am');
    setAddress(currentUser?.address || 'አዲስ አበባ፣ ኢትዮጵያ');
    setRoleTitle(currentUser?.roleTitle || 'የማህበረሰብ አባል (Community Member)');
    setAvatarUrl(currentUser?.avatarUrl || DEFAULT_AVATAR);
    setPassword('');
    setConfirmPassword('');
    setShowPassword(false);
    setShowConfirmPassword(false);
    setErrorMessage(null);
  }, [isOpen, currentUser, currentLang]);

  // 60-second resend countdown timer during OTP verification step
  useEffect(() => {
    if (!isOpen || signupStep !== 2 || resendCooldown <= 0) return;
    const timer = setTimeout(() => {
      setResendCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearTimeout(timer);
  }, [isOpen, signupStep, resendCooldown]);

  if (!isOpen) return null;

  const getStoredAccounts = (): Record<string, StoredAccount> => {
    try {
      const data = localStorage.getItem('oneworld_registered_accounts');
      return data ? JSON.parse(data) : {};
    } catch {
      return {};
    }
  };

  const saveStoredAccount = (acc: StoredAccount, previousPhone?: string) => {
    try {
      const accounts = getStoredAccounts();
      if (previousPhone) {
        const prevKey = previousPhone.replace(/[\s\-()]/g, '').toLowerCase();
        const prevLower = previousPhone.trim().toLowerCase();
        const nextKey = acc.phoneNumber.replace(/[\s\-()]/g, '').toLowerCase();
        if (prevKey !== nextKey) delete accounts[prevKey];
        if (prevLower !== nextKey) delete accounts[prevLower];
      }
      const key = acc.phoneNumber.replace(/[\s\-()]/g, '').toLowerCase();
      accounts[key] = acc;
      localStorage.setItem('oneworld_registered_accounts', JSON.stringify(accounts));
    } catch {}
  };

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          setAvatarUrl(reader.result);
        }
      };
      reader.readAsDataURL(file);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    const cleanPhone = identifier.trim();
    const digitsOnly = cleanPhone.replace(/\D/g, '');
    if (!cleanPhone || cleanPhone.includes('@') || digitsOnly.length < 7 || digitsOnly.length > 15) {
      setErrorMessage('እባክዎ ትክክለኛ ስልክ ቁጥር ብቻ ያስገቡ! (ምሳሌ፡ 0911... ወይም +2519...)');
      return;
    }

    const accounts = getStoredAccounts();
    const accountKey = cleanPhone.replace(/[\s\-()]/g, '').toLowerCase();

    // 1. EDIT EXISTING PROFILE MODE
    if (authMode === 'edit' && currentUser) {
      if (!fullName.trim()) {
        setErrorMessage('እባክዎ ሙሉ ስምዎን ያስገቡ!');
        return;
      }

      if (password || confirmPassword) {
        if (password.length < 6) {
          setErrorMessage('አዲሱ የይለፍ ቃል ቢያንስ ከ6 አሀዝ ያላነሰ መሆን አለበት!');
          return;
        }
        if (password !== confirmPassword) {
          setErrorMessage('ያስገቡት የይለፍ ቃልና ማረጋገጫው አይመሳሰልም! እባክዎ የዓይን ምልክቱን ተጭነው ያረጋግጡ።');
          return;
        }
      }

      setIsSubmitting(true);
      const updatedFallback: UserProfile = {
        ...currentUser,
        phoneNumber: cleanPhone,
        fullName: fullName.trim(),
        gender,
        age: Number(age) || currentUser.age || 26,
        nationality: nationality.trim() || currentUser.nationality,
        address: address.trim() || 'ኢትዮጵያ',
        roleTitle: roleTitle.trim() || 'የማህበረሰብ አባል',
        avatarUrl,
        isGuest: false
      };

      try {
        const token = getStoredSessionToken();
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (token) headers.Authorization = `Bearer ${token}`;
        const res = await fetch(getApiUrl('/api/auth/profile'), {
          method: 'PUT',
          credentials: 'include',
          headers,
          body: JSON.stringify({
            currentPhoneNumber: currentUser.phoneNumber,
            idNumber: currentUser.idNumber,
            phoneNumber: cleanPhone,
            fullName: fullName.trim(),
            gender,
            age: Number(age) || 26,
            nationality: nationality.trim() || 'ኢትዮጵያዊ (Ethiopian)',
            address: address.trim() || 'ኢትዮጵያ',
            roleTitle: roleTitle.trim() || 'የማህበረሰብ አባል',
            avatarUrl,
            newPassword: password || undefined
          })
        });

        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setErrorMessage(data?.error || 'ፕሮፋይሉን ማስተካከል አልተቻለም። እባክዎ እንደገና ይሞክሩ።');
          setIsSubmitting(false);
          return;
        }

        const savedProfile: UserProfile = data.profile || updatedFallback;
        const oldKey = currentUser.phoneNumber.replace(/[\s\-()]/g, '').toLowerCase();
        const existingLocal = accounts[oldKey] || accounts[currentUser.phoneNumber.toLowerCase()];
        saveStoredAccount(
          {
            phoneNumber: cleanPhone,
            passwordHash: password || existingLocal?.passwordHash || '',
            profile: savedProfile
          },
          currentUser.phoneNumber
        );
        onSaveProfile(savedProfile, data?.sessionToken);
        onClose();
      } catch {
        // Offline resilience
        const oldKey = currentUser.phoneNumber.replace(/[\s\-()]/g, '').toLowerCase();
        const existingLocal = accounts[oldKey] || accounts[currentUser.phoneNumber.toLowerCase()];
        saveStoredAccount(
          {
            phoneNumber: cleanPhone,
            passwordHash: password || existingLocal?.passwordHash || '',
            profile: updatedFallback
          },
          currentUser.phoneNumber
        );
        onSaveProfile(updatedFallback);
        onClose();
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    // Password check for sign in / sign up
    if (password.length < 6) {
      setErrorMessage('የይለፍ ቃል (Password) ቢያንስ ከ6 አሀዝ ያላነሰ መሆን አለበት!');
      return;
    }

    const requestOtpForPhone = async (cleanPhone: string): Promise<boolean> => {
      try {
        const res = await fetch(getApiUrl('/api/auth/send-otp'), {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ phoneNumber: cleanPhone })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data?.ok) {
          setErrorMessage(data?.error || 'የSMS ማረጋገጫ ኮድ መላክ አልተቻለም። እባክዎ እንደገና ይሞክሩ።');
          return false;
        }
        setResendCooldown(60);
        setOtpCode('');
        if (data.devOtp) {
          setDevOtpNotice(String(data.devOtp));
          setOtpProviderNotice(null);
        } else {
          setDevOtpNotice(null);
          setOtpProviderNotice(`ወደ ${cleanPhone} ባለ 6 አሀዝ የSMS ማረጋገጫ ኮድ ተልኳል።`);
        }
        setSignupStep(2);
        return true;
      } catch {
        setErrorMessage('ከሰርቨሩ ጋር መገናኘት አልተቻለም። እባክዎ ኢንተርኔትዎን አረጋግጠው እንደገና ይሞክሩ።');
        return false;
      }
    };

    // 2. SIGN UP MODE (2-Step SMS OTP Verification Flow)
    if (authMode === 'signup') {
      if (password !== confirmPassword) {
        setErrorMessage('ያስገቡት የይለፍ ቃልና ማረጋገጫው አይመሳሰልም! እባክዎ የዓይን ምልክቱን ተጭነው ያረጋግጡ።');
        return;
      }
      if (!fullName.trim()) {
        setErrorMessage('እባክዎ ሙሉ ስምዎን ያስገቡ!');
        return;
      }

      // Step 1: Validate inputs & send 6-digit SMS OTP
      if (signupStep === 1) {
        setIsSubmitting(true);
        try {
          await requestOtpForPhone(cleanPhone);
        } finally {
          setIsSubmitting(false);
        }
        return;
      }

      // Step 2: Verify 6-digit OTP & complete PostgreSQL account registration
      const cleanOtp = otpCode.replace(/\D/g, '').trim();
      if (!/^\d{6}$/.test(cleanOtp)) {
        setErrorMessage('እባክዎ ወደ ስልክዎ የተላከውን ባለ 6 አሀዝ የማረጋገጫ ኮድ ያስገቡ!');
        return;
      }

      setIsSubmitting(true);
      try {
        const verifyRes = await fetch(getApiUrl('/api/auth/verify-otp'), {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            phoneNumber: cleanPhone,
            code: cleanOtp
          })
        });
        const verifyData = await verifyRes.json().catch(() => ({}));
        if (!verifyRes.ok || !verifyData?.otpToken) {
          setErrorMessage(verifyData?.error || 'የገባው ባለ 6 አሀዝ ኮድ ትክክል አይደለም። እባክዎ እንደገና ያረጋግጡ።');
          setIsSubmitting(false);
          return;
        }

        const res = await fetch(getApiUrl('/api/auth/register'), {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            phoneNumber: cleanPhone,
            password,
            fullName: fullName.trim(),
            gender,
            age: Number(age) || 26,
            nationality,
            address: address.trim() || 'ኢትዮጵያ',
            roleTitle: roleTitle.trim() || 'የማህበረሰብ አባል',
            avatarUrl,
            preferredLang: selectedLang,
            otpToken: verifyData.otpToken
          })
        });

        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setErrorMessage(data?.error || 'ምዝገባው አልተሳካም። እባክዎ እንደገና ይሞክሩ።');
          setIsSubmitting(false);
          return;
        }

        const profile: UserProfile = data.profile;
        saveStoredAccount({
          phoneNumber: cleanPhone,
          passwordHash: '',
          profile
        });
        onSelectLang?.(selectedLang);
        onSaveProfile(profile, data?.sessionToken);
        onClose();
      } catch {
        setErrorMessage('ምዝገባውን በማጠናቀቅ ላይ የኔትወርክ ችግር ተፈጥሯል። እባክዎ እንደገና ይሞክሩ።');
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    // 3. SIGN IN MODE
    setIsSubmitting(true);
    try {
      const res = await fetch(getApiUrl('/api/auth/login'), {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phoneNumber: cleanPhone, password })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.profile) {
        saveStoredAccount({ phoneNumber: cleanPhone, passwordHash: password, profile: data.profile });
        onSaveProfile({ ...data.profile, isGuest: false }, data?.sessionToken);
        onClose();
        setIsSubmitting(false);
        return;
      }
      if (res.status === 401 || res.status === 404) {
        setErrorMessage(data?.error || 'ስልክ ቁጥሩ ወይም የይለፍ ቃሉ የተሳሳተ ነው!');
        setIsSubmitting(false);
        return;
      }
    } catch {
      // Offline fallback check
    } finally {
      setIsSubmitting(false);
    }

    const existing = accounts[accountKey] || accounts[cleanPhone.toLowerCase()];
    if (!existing) {
      setErrorMessage('ይህ ስልክ ቁጥር አልተመዘገበም! እባክዎ መጀመሪያ "አዲስ ምዝገባ (Sign Up)" የሚለውን ይምረጡ።');
      return;
    }

    if (existing.passwordHash !== password) {
      setErrorMessage('የተሳሳተ የይለፍ ቃል ነው! እባክዎ ትክክለኛ የይለፍ ቃል ያስገቡ።');
      return;
    }

    onSaveProfile({ ...existing.profile, isGuest: false });
    onClose();
  };

  const handleResendOtp = async () => {
    if (resendCooldown > 0 || isSubmitting) return;
    setErrorMessage(null);
    const cleanPhone = identifier.trim();
    setIsSubmitting(true);
    try {
      const res = await fetch(getApiUrl('/api/auth/send-otp'), {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phoneNumber: cleanPhone })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        setErrorMessage(data?.error || 'ኮዱን እንደገና መላክ አልተቻለም።');
        return;
      }
      setResendCooldown(60);
      setOtpCode('');
      if (data.devOtp) {
        setDevOtpNotice(String(data.devOtp));
        setOtpProviderNotice(null);
      } else {
        setDevOtpNotice(null);
        setOtpProviderNotice(`አዲስ ባለ 6 አሀዝ ኮድ ወደ ${cleanPhone} ተልኳል።`);
      }
    } catch {
      setErrorMessage('ከሰርቨሩ ጋር መገናኘት አልተቻለም።');
    } finally {
      setIsSubmitting(false);
    }
  };

  const showProfileFields = (authMode === 'signup' && signupStep === 1) || authMode === 'edit';
  const showOtpStep = authMode === 'signup' && signupStep === 2;
  const passwordMismatch =
    confirmPassword.length > 0 && password !== confirmPassword;
  const passwordMatch =
    password.length >= 6 && confirmPassword.length > 0 && password === confirmPassword;

  return (
    <div className="fixed inset-0 z-50 flex items-start sm:items-center justify-center p-2.5 sm:p-4 bg-black/85 backdrop-blur-md animate-fadeIn overflow-y-auto">
      <div className="bg-[#101524] border border-slate-700 rounded-3xl w-full max-w-xl p-4 sm:p-6 md:p-8 shadow-2xl relative my-2 sm:my-8">
        {canDismiss && (
          <button
            type="button"
            onClick={onClose}
            aria-label="ዝጋ"
            className="absolute top-3.5 right-3.5 text-slate-400 hover:text-white p-1.5 rounded-xl bg-slate-800/80 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        )}

        <div className="flex items-center gap-3 mb-4 pr-8">
          <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-2xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-400 flex-shrink-0">
            {authMode === 'edit' ? (
              <Edit3 className="w-5 h-5 sm:w-6 sm:h-6" />
            ) : showOtpStep ? (
              <ShieldCheck className="w-5 h-5 sm:w-6 sm:h-6" />
            ) : (
              <User className="w-5 h-5 sm:w-6 sm:h-6" />
            )}
          </div>
          <div className="min-w-0">
            <h3 className="text-base font-black text-white break-words">
              {authMode === 'edit'
                ? 'ፕሮፋይልዎን ያስተካክሉ (Edit Profile)'
                : authMode === 'signin'
                ? 'ወደ መለያዎ ይግቡ (Sign In)'
                : showOtpStep
                ? 'የSMS ማረጋገጫ (Verify Phone OTP)'
                : 'ሉዓላዊ መለያ ይፍጠሩ (Create Sovereign Account)'}
            </h3>
            <p className="text-xs text-slate-400 mt-0.5 break-words">
              {authMode === 'edit'
                ? 'በምዝገባ ወቅት የነበረ ስህተት ካለ ስም፣ ስልክ፣ ፎቶ ወይም ሌላ መረጃዎን እዚህ ያስተካክሉ'
                : authMode === 'signin'
                ? 'በተመዘገቡበት ስልክ ቁጥርና ፓስዋርድ በፍጥነት ይግቡ'
                : showOtpStep
                ? `ወደ ${identifier.trim()} የተላከውን ባለ 6 አሀዝ ኮድ ያስገቡ`
                : 'ደረጃ 1/2 — መረጃዎን ያስገቡና በSMS ማረጋገጫ ኮድ ይመዝገቡ'}
            </p>
          </div>
        </div>

        {errorMessage && (
          <div className="mb-4 p-3 rounded-2xl bg-red-950/80 border border-red-500/60 text-red-200 text-xs font-bold flex items-start gap-2 animate-fadeIn">
            <AlertTriangle className="w-4 h-4 text-red-400 flex-shrink-0 mt-0.5" />
            <span className="break-words">{errorMessage}</span>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-1.5 p-1 bg-slate-900/90 border border-slate-800 rounded-2xl mb-5">
          {isLoggedInUser && (
            <button
              type="button"
              onClick={() => {
                setAuthMode('edit');
                setSignupStep(1);
                setErrorMessage(null);
              }}
              className={`flex-1 min-w-[110px] py-2 px-2 text-xs font-black rounded-xl transition-all cursor-pointer flex items-center justify-center gap-1 ${
                authMode === 'edit'
                  ? 'bg-amber-500 text-slate-950 shadow-md'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Edit3 className="w-3.5 h-3.5" />
              <span>ፕሮፋይል አስተካክል</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setAuthMode('signin');
              setSignupStep(1);
              setErrorMessage(null);
            }}
            className={`flex-1 min-w-[100px] py-2 px-2 text-xs font-black rounded-xl transition-all cursor-pointer ${
              authMode === 'signin'
                ? 'bg-amber-500 text-slate-950 shadow-md'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            መግቢያ (Sign In)
          </button>
          <button
            type="button"
            onClick={() => {
              setAuthMode('signup');
              setSignupStep(1);
              setErrorMessage(null);
            }}
            className={`flex-1 min-w-[110px] py-2 px-2 text-xs font-black rounded-xl transition-all cursor-pointer ${
              authMode === 'signup'
                ? 'bg-amber-500 text-slate-950 shadow-md'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            Create Sovereign Account
          </button>
        </div>

        {authMode === 'signup' && (
          <div className="flex items-center gap-2 mb-4 px-1">
            <div className={`flex-1 h-1.5 rounded-full transition-all ${signupStep >= 1 ? 'bg-amber-500' : 'bg-slate-800'}`} />
            <div className={`flex-1 h-1.5 rounded-full transition-all ${signupStep === 2 ? 'bg-emerald-500' : 'bg-slate-800'}`} />
            <span className="text-[11px] font-bold text-slate-400 whitespace-nowrap">
              {signupStep === 1 ? 'ደረጃ 1 / 2' : 'ደረጃ 2 / 2'}
            </span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {showProfileFields && (
            <div className="flex flex-col sm:flex-row sm:items-center gap-3.5 p-3 bg-slate-900/60 border border-slate-800 rounded-2xl">
              <div className="relative self-center sm:self-auto flex-shrink-0">
                <img
                  src={avatarUrl}
                  alt="Profile Preview"
                  className="w-16 h-16 rounded-full object-cover border-2 border-amber-500 shadow-md shadow-amber-500/20"
                />
                <div className="absolute -bottom-1 -right-1 bg-amber-500 rounded-full p-1 text-slate-950 border border-slate-900 shadow">
                  <Camera className="w-3 h-3" />
                </div>
              </div>
              <div className="flex-1 text-center sm:text-left min-w-0">
                <label className="block text-xs font-bold text-slate-200 mb-1">
                  የፕሮፋይል ፎቶ (Profile Photo) *
                </label>
                <p className="text-[11px] text-slate-400 mb-2">
                  በቪዲዮና በወንበር ላይ የሚታየውን ትክክለኛ ፎቶዎን ይምረጡ
                </p>
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-lg text-xs font-black cursor-pointer transition shadow">
                  <Camera className="w-3.5 h-3.5" />
                  <span>ፎቶ ቀይር</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handlePhotoUpload}
                    className="hidden"
                  />
                </label>
              </div>
            </div>
          )}

          {!showOtpStep && (
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">
                ስልክ ቁጥር (Phone Number) *
              </label>
              <div className="relative">
                <Phone className="w-4 h-4 text-slate-500 absolute left-3 top-2.5" />
                <input
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  required
                  placeholder="09... / 07... / +2519..."
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl pl-9 pr-3 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-amber-400 font-mono"
                />
              </div>
            </div>
          )}

          {showProfileFields && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    ሙሉ ስም (Full Name) *
                  </label>
                  <input
                    type="text"
                    autoComplete="name"
                    required
                    placeholder="ሙሉ ስምዎ..."
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-amber-400 font-bold"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    ፆታ
                  </label>
                  <select
                    value={gender}
                    onChange={(e) => setGender(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-amber-400"
                  >
                    <option value="ወንድ (Male)">ወንድ (Male)</option>
                    <option value="ሴት (Female)">ሴት (Female)</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    ሀገር / ዜግነት (Country / Nationality)
                  </label>
                  <input
                    type="text"
                    value={nationality}
                    onChange={(e) => setNationality(e.target.value)}
                    placeholder="ኢትዮጵያ (Ethiopia)"
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-amber-400"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    ቋንቋ (Language)
                  </label>
                  <div className="relative">
                    <Globe className="w-4 h-4 text-slate-500 absolute left-3 top-2.5 pointer-events-none" />
                    <select
                      value={selectedLang}
                      onChange={(e) => {
                        const lang = e.target.value as AppLanguage;
                        setSelectedLang(lang);
                        onSelectLang?.(lang);
                      }}
                      className="w-full bg-slate-950 border border-slate-700 rounded-xl pl-9 pr-3 py-2 text-xs text-white focus:outline-none focus:border-amber-400"
                    >
                      {APP_LANGUAGES.map((l) => (
                        <option key={l.code} value={l.code}>
                          {l.flag} {l.nativeName} ({l.name})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    እድሜ
                  </label>
                  <input
                    type="number"
                    min={14}
                    max={120}
                    value={age}
                    onChange={(e) => setAge(Number(e.target.value))}
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-amber-400"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    አድራሻ (ከተማ / ሀገር)
                  </label>
                  <input
                    type="text"
                    placeholder="አዲስ አበባ..."
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-amber-400"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    የስራ ዘርፍ / ሀላፊነት
                  </label>
                  <input
                    type="text"
                    value={roleTitle}
                    onChange={(e) => setRoleTitle(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-amber-400"
                  />
                </div>
              </div>
            </>
          )}

          {/* Password & Confirm Password (Hidden on OTP Step 2) */}
          {!showOtpStep && (
            <div className="p-3 bg-slate-900/45 border border-slate-800/90 rounded-2xl space-y-2.5">
              {authMode === 'edit' && (
                <div className="text-[11px] font-bold text-amber-300">
                  🔒 የይለፍ ቃል መቀየር ከፈለጉ ብቻ ከታች ያስገቡ (ባይቀይሩት ባዶ ይተዉት)፦
                </div>
              )}
              <div className={`grid gap-3 ${authMode === 'signup' || authMode === 'edit' ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'}`}>
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    {authMode === 'edit' ? 'አዲስ የይለፍ ቃል (አማራጭ)' : 'የይለፍ ቃል (ቢያንስ 6 አሀዝ) *'}
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-500 absolute left-3 top-2.5" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      autoComplete={authMode === 'signin' ? 'current-password' : 'new-password'}
                      required={authMode !== 'edit'}
                      minLength={authMode === 'edit' && !password ? undefined : 6}
                      placeholder="ቢያንስ 6 አሀዝ..."
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full bg-slate-950 border border-slate-700 rounded-xl pl-9 pr-11 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-amber-400"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'የይለፍ ቃል ደብቅ' : 'የይለፍ ቃል አሳይ'}
                      title={showPassword ? 'የይለፍ ቃል ደብቅ' : 'የይለፍ ቃል አሳይ'}
                      className="absolute right-2 top-1.5 p-1.5 rounded-lg text-amber-400 hover:bg-slate-800 cursor-pointer transition"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {(authMode === 'signup' || authMode === 'edit') && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">
                      {authMode === 'edit' ? 'አዲሱን የይለፍ ቃል ያረጋግጡ' : 'የይለፍ ቃል ማረጋገጫ *'}
                    </label>
                    <div className="relative">
                      <KeyRound className="w-4 h-4 text-slate-500 absolute left-3 top-2.5" />
                      <input
                        type={showConfirmPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        required={authMode === 'signup' || password.length > 0}
                        minLength={authMode === 'edit' && !password && !confirmPassword ? undefined : 6}
                        placeholder="የይለፍ ቃሉን ደግመው ይጻፉ..."
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        className={`w-full bg-slate-950 border rounded-xl pl-9 pr-11 py-2 text-xs text-white placeholder-slate-500 focus:outline-none ${
                          passwordMismatch
                            ? 'border-red-500 focus:border-red-400'
                            : passwordMatch
                            ? 'border-emerald-500 focus:border-emerald-400'
                            : 'border-slate-700 focus:border-amber-400'
                        }`}
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirmPassword((prev) => !prev)}
                        aria-label={showConfirmPassword ? 'ማረጋገጫ ደብቅ' : 'ማረጋገጫ አሳይ'}
                        title={showConfirmPassword ? 'ማረጋገጫ ደብቅ' : 'ማረጋገጫ አሳይ'}
                        className="absolute right-2 top-1.5 p-1.5 rounded-lg text-amber-400 hover:bg-slate-800 cursor-pointer transition"
                      >
                        {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {(authMode === 'signup' || (authMode === 'edit' && (password || confirmPassword))) && (passwordMismatch || passwordMatch) && (
                <div className={`text-[11px] font-bold flex items-center gap-1.5 ${
                  passwordMatch ? 'text-emerald-400' : 'text-red-400'
                }`}>
                  {passwordMatch ? (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5 flex-shrink-0" />
                      <span>የይለፍ ቃሉ በትክክል ተመሳስሏል!</span>
                    </>
                  ) : (
                    <>
                      <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0" />
                      <span>ያስገቡት የይለፍ ቃል አይመሳሰልም — የዓይን ምልክቱን (👁) ነክተው ያረጋግጡ</span>
                    </>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Step 2: 6-Digit SMS OTP Verification Panel */}
          {showOtpStep && (
            <div className="p-4 sm:p-5 bg-slate-900/70 border border-amber-500/30 rounded-2xl space-y-4 animate-fadeIn">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 text-xs text-slate-300 font-bold">
                  <MessageSquareCode className="w-4 h-4 text-amber-400" />
                  <span>ስልክ ቁጥር፦ <span className="font-mono text-white">{identifier.trim()}</span></span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSignupStep(1);
                    setErrorMessage(null);
                  }}
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-400 hover:text-amber-300 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>መረጃ አስተካክል (Edit)</span>
                </button>
              </div>

              {devOtpNotice && (
                <div className="p-3 rounded-xl bg-amber-950/60 border border-amber-500/50 text-amber-200 text-xs space-y-1">
                  <div className="font-black text-amber-300">
                    የሙከራ SMS ማረጋገጫ ኮድ (Test OTP Mode):
                  </div>
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-[11px] text-amber-100/90">
                      የSMS አገልግሎት ቁልፍ ስላልተገጠመ ለሙከራ ይህን ኮድ ይጠቀሙ፦
                    </span>
                    <span className="px-2.5 py-1 rounded-lg bg-slate-950 border border-amber-400/60 font-mono font-black text-sm tracking-widest text-amber-300">
                      {devOtpNotice}
                    </span>
                  </div>
                </div>
              )}

              {otpProviderNotice && !devOtpNotice && (
                <div className="p-3 rounded-xl bg-emerald-950/60 border border-emerald-500/40 text-emerald-200 text-xs font-bold flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 flex-shrink-0" />
                  <span>{otpProviderNotice}</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-200 mb-1.5">
                  ባለ 6 አሀዝ የSMS ማረጋገጫ ኮድ (6-Digit Verification Code) *
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  required
                  autoFocus
                  placeholder="• • • • • •"
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  className="w-full bg-slate-950 border border-slate-700 focus:border-amber-400 rounded-xl px-4 py-3 text-center text-xl font-mono font-black tracking-[0.45em] text-white placeholder-slate-600 focus:outline-none"
                />
                <div className="flex items-center justify-between gap-2 mt-2.5 text-[11px]">
                  <span className="text-slate-400">ኮዱ ለ5 ደቂቃ ያገለግላል (Expires in 5 min)</span>
                  <button
                    type="button"
                    disabled={resendCooldown > 0 || isSubmitting}
                    onClick={handleResendOtp}
                    className={`inline-flex items-center gap-1 font-bold transition ${
                      resendCooldown > 0 || isSubmitting
                        ? 'text-slate-500 cursor-not-allowed'
                        : 'text-amber-400 hover:text-amber-300 cursor-pointer'
                    }`}
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>
                      {resendCooldown > 0
                        ? `እንደገና ላክ (${resendCooldown}s)`
                        : 'ኮድ እንደገና ላክ (Resend OTP)'}
                    </span>
                  </button>
                </div>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800">
            {currentUser && onLogout ? (
              <button
                type="button"
                onClick={() => {
                  onLogout();
                  onClose();
                }}
                className="px-4 py-2 bg-red-950/60 hover:bg-red-900 border border-red-700/60 text-red-300 rounded-xl text-xs font-bold cursor-pointer transition"
              >
                ውጣ (Sign Out)
              </button>
            ) : <div />}

            <div className="flex flex-wrap items-center gap-2 ml-auto">
              {canDismiss && (
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-400 hover:text-white cursor-pointer"
                >
                  ተመለስ
                </button>
              )}
              <button
                type="submit"
                disabled={isSubmitting}
                className="px-5 py-2.5 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 disabled:opacity-60 text-slate-950 font-black rounded-xl text-xs shadow-lg shadow-amber-950/40 cursor-pointer transition flex items-center gap-1.5"
              >
                {isSubmitting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : authMode === 'edit' ? (
                  <Save className="w-3.5 h-3.5" />
                ) : authMode === 'signin' ? (
                  <LogIn className="w-3.5 h-3.5" />
                ) : showOtpStep ? (
                  <ShieldCheck className="w-3.5 h-3.5" />
                ) : (
                  <UserPlus className="w-3.5 h-3.5" />
                )}
                <span>
                  {authMode === 'edit'
                    ? 'ለውጦችን አስቀምጥ (Save Changes)'
                    : authMode === 'signin'
                    ? 'ግባ (Sign In)'
                    : showOtpStep
                    ? 'Verify & Complete Registration'
                    : 'Send Verification Code (OTP)'}
                </span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
