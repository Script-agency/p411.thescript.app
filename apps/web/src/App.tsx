import { BrowserRouter, Route, Routes } from 'react-router-dom';

import { AuthProvider } from './auth/AuthContext';
import { Layout } from './components/Layout';
import { AdminAuditPage } from './pages/AdminAuditPage';
import { AdminCategoriesPage } from './pages/AdminCategoriesPage';
import { AdminSettingsPage } from './pages/AdminSettingsPage';
import { AdminTagsPage } from './pages/AdminTagsPage';
import { AdminUsersPage } from './pages/AdminUsersPage';
import { EntriesPage } from './pages/EntriesPage';
import { EntryCreatePage } from './pages/EntryCreatePage';
import { EntryDetailPage } from './pages/EntryDetailPage';
import { EntryEditPage } from './pages/EntryEditPage';
import { ForgotPasswordPage } from './pages/ForgotPasswordPage';
import { HomePage } from './pages/HomePage';
import { LoginPage } from './pages/LoginPage';
import { MyEntriesPage } from './pages/MyEntriesPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { ProfilePage } from './pages/ProfilePage';
import { RegisterPage } from './pages/RegisterPage';
import { ResetPasswordPage } from './pages/ResetPasswordPage';
import { SearchPage } from './pages/SearchPage';
import { VerifyEmailPage } from './pages/VerifyEmailPage';
import { ConfirmProvider } from './ui/confirm';
import { PlatformSettingsProvider } from './settings/PlatformSettingsContext';
import { ThemeProvider } from './theme/ThemeProvider';

function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <PlatformSettingsProvider>
          <ThemeProvider>
            <ConfirmProvider>
              <Routes>
                <Route element={<Layout />}>
                  <Route index element={<HomePage />} />
                  <Route path="login" element={<LoginPage />} />
                  <Route path="forgot-password" element={<ForgotPasswordPage />} />
                  <Route path="reset-password" element={<ResetPasswordPage />} />
                  <Route path="register" element={<RegisterPage />} />
                  <Route path="verify-email" element={<VerifyEmailPage />} />
                  <Route path="me" element={<ProfilePage />} />
                  <Route path="me/entries" element={<MyEntriesPage />} />
                  <Route path="search" element={<SearchPage />} />
                  <Route path="entries" element={<EntriesPage />} />
                  <Route path="entries/new" element={<EntryCreatePage />} />
                  <Route path="entries/:id" element={<EntryDetailPage />} />
                  <Route path="entries/:id/edit" element={<EntryEditPage />} />
                  <Route path="admin/users" element={<AdminUsersPage />} />
                  <Route path="admin/categories" element={<AdminCategoriesPage />} />
                  <Route path="admin/tags" element={<AdminTagsPage />} />
                  <Route path="admin/audit" element={<AdminAuditPage />} />
                  <Route path="admin/settings" element={<AdminSettingsPage />} />
                  <Route path="*" element={<NotFoundPage />} />
                </Route>
              </Routes>
            </ConfirmProvider>
          </ThemeProvider>
        </PlatformSettingsProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}

export default App;
