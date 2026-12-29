import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import LanguageToggle from './components/LanguageToggle.jsx'
import {
  JoinSocietyRoute,
  NoMembershipRoute,
  PendingOrRejectedRoute,
  PublicOnlyRoute,
  RoleRoute,
} from './components/RouteGuards.jsx'
import { AuthProvider } from './context/AuthContext.jsx'
import { LanguageProvider } from './context/LanguageContext.jsx'
import CreateOrJoin from './screens/CreateOrJoin.jsx'
import CreateSociety from './screens/CreateSociety.jsx'
import JoinSociety from './screens/JoinSociety.jsx'
import Login from './screens/Login.jsx'
import PendingApproval from './screens/PendingApproval.jsx'
import Splash from './screens/Splash.jsx'
import GuardHome from './screens/guard/GuardHome.jsx'
import VisitorProfile from './screens/guard/VisitorProfile.jsx'
import ResidentHome from './screens/resident/ResidentHome.jsx'
import VisitRequest from './screens/resident/VisitRequest.jsx'
import GuardShifts from './screens/secretary/GuardShifts.jsx'
import JoinRequests from './screens/secretary/JoinRequests.jsx'

export default function App() {
  return (
    <LanguageProvider>
      <AuthProvider>
        <BrowserRouter>
          <div className="mobile-backdrop">
            <div className="mobile-shell">
              <LanguageToggle />
              <div className="mobile-scroll flex flex-col">
                <div className="flex-1">
                  <Routes>
                    <Route path="/" element={<Splash />} />

                    <Route
                      path="/login"
                      element={
                        <PublicOnlyRoute>
                          <Login />
                        </PublicOnlyRoute>
                      }
                    />

                    <Route
                      path="/create-or-join"
                      element={
                        <NoMembershipRoute>
                          <CreateOrJoin />
                        </NoMembershipRoute>
                      }
                    />
                    <Route
                      path="/create-society"
                      element={
                        <NoMembershipRoute>
                          <CreateSociety />
                        </NoMembershipRoute>
                      }
                    />
                    <Route
                      path="/join-society"
                      element={
                        <JoinSocietyRoute>
                          <JoinSociety />
                        </JoinSocietyRoute>
                      }
                    />
                    <Route
                      path="/pending-approval"
                      element={
                        <PendingOrRejectedRoute>
                          <PendingApproval />
                        </PendingOrRejectedRoute>
                      }
                    />

                    <Route
                      path="/secretary/join-requests"
                      element={
                        <RoleRoute allowedRole="secretary">
                          <JoinRequests />
                        </RoleRoute>
                      }
                    />
                    <Route
                      path="/secretary/guard-shifts"
                      element={
                        <RoleRoute allowedRole="secretary">
                          <GuardShifts />
                        </RoleRoute>
                      }
                    />

                    <Route
                      path="/guard"
                      element={
                        <RoleRoute allowedRole="guard">
                          <GuardHome />
                        </RoleRoute>
                      }
                    />
                    <Route
                      path="/guard/visitor"
                      element={
                        <RoleRoute allowedRole="guard">
                          <VisitorProfile />
                        </RoleRoute>
                      }
                    />
                    <Route
                      path="/guard/visitor/:visitorId"
                      element={
                        <RoleRoute allowedRole="guard">
                          <VisitorProfile />
                        </RoleRoute>
                      }
                    />

                    <Route
                      path="/resident"
                      element={
                        <RoleRoute allowedRole="resident">
                          <ResidentHome />
                        </RoleRoute>
                      }
                    />
                    <Route
                      path="/resident/visit"
                      element={
                        <RoleRoute allowedRole="resident">
                          <VisitRequest />
                        </RoleRoute>
                      }
                    />
                    <Route
                      path="/resident/visit/:visitId"
                      element={
                        <RoleRoute allowedRole="resident">
                          <VisitRequest />
                        </RoleRoute>
                      }
                    />

                    <Route path="*" element={<Navigate to="/" replace />} />
                  </Routes>
                </div>
              </div>
            </div>
          </div>
        </BrowserRouter>
      </AuthProvider>
    </LanguageProvider>
  )
}
