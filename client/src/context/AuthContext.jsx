
import { createContext, useContext, useState, useEffect,  useCallback } from "react";
import {
    getCurrentUser,
    loginUser as loginApi,
    registerUser as registerApi,
    verifyEmail as verifyEmailApi,
    logoutUser as logoutApi,
    getCsrfToken,
} from "../services/auth.service.js";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
    const [user, setUser] = useState(null);
    const [authLoading, setAuthLoading] = useState(true);
    const [csrfToken, setCsrfToken] = useState(null);
    const [authError, setAuthError] = useState(null);
    
    async function register(userData) {
        const csrfResponse = await getCsrfToken();
        const initialCsrfToken = csrfResponse.data.csrfToken;

        return registerApi(userData, initialCsrfToken);
    }

    const verifyEmail = useCallback(async (token) => {
        const csrfResponse = await getCsrfToken();
        const initialCsrfToken = csrfResponse.data.csrfToken;

        return verifyEmailApi(token, initialCsrfToken);
    }, []);

    async function login(credentials) {
        if (authLoading) {
            throw new Error("Authentication is still initializing");
        }

        const csrfResponse = await getCsrfToken();
        const initialCsrfToken = csrfResponse.data.csrfToken;

        const response = await loginApi(credentials, initialCsrfToken);

        setUser(response.data.user);
        setCsrfToken(response.data.csrfToken);

        return response.data.csrfToken;
    }

    async function logout() {
        if (!csrfToken) {
            throw new Error("CSRF token is unavailable");
        }

        await logoutApi(csrfToken);

        setUser(null);
        setCsrfToken(null);
    }
    
    async function checkSession() {
        setAuthLoading(true);
        setAuthError(null);

        try {
            const response = await getCurrentUser();
            setUser(response.data.user);

            const csrfResponse = await getCsrfToken();
            setCsrfToken(csrfResponse.data.csrfToken);
        } catch (error) {
            if (error.status === 401) {
                setUser(null);
                setCsrfToken(null);
                setAuthError(null);
            } else {
                setAuthError(error);
                console.error("Session check failed:", error);
            }
        } finally {
            setAuthLoading(false);
        }
    }

    useEffect(() => {
        checkSession();
    }, []);

    const value = {
        user,
        setUser,
        authLoading,
        setAuthLoading,
        authError,
        csrfToken,
        login,
        register,
        verifyEmail,
        logout,
        checkSession,
    };
    
    return (
        <AuthContext.Provider value={value}>
            {children}
        </AuthContext.Provider>
    );
}

export function useAuth() {
    const context = useContext(AuthContext);

    if (!context) {
        throw new Error("useAuth must be used inside AuthProvider");
    }

    return context;
}
