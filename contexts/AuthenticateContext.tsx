'use client';
import { AuthenticateContextValue } from "@/types/auth";
import { createContext, ReactNode, useCallback, useEffect, useState } from "react";
import { authClient } from "@/lib/authClient";

export const AuthenticateContext = createContext<AuthenticateContextValue>({
  user: null,
  error: null,
  is_loading: false,
});

interface AuthenticateProviderProps{
  children: ReactNode
};

export function AuthenticateProvider({ children }: AuthenticateProviderProps) {
  const [auth, setAuth] = useState<AuthenticateContextValue>({
    user: null,
    error: null,
    is_loading: true,
  })
  useEffect(() => {
    void checkSession();
  }, []);
  // the check session function is the behavior that can be used globally across the application, to verify if a user is authenticated whenever needed. 
  // In addition it refreshes user object data with the latest data, otherwise it will clear the USER object and set any error it runs into.
  const checkSession = useCallback(async () => {
    try{
      // using the authClient class we call the GetUser function to get user data
      
      setAuth((prev) => ({
        ...prev,
        is_loading: true
      }))
      const { user, error } = await authClient.GetUser();

      if (error) console.error("Could not check who is signed in:", error)

      // No user and no error: nobody is signed in.
      setAuth((prev) => ({
        ...prev,
        user: user ?? null,
        error: error ?? null,
        is_loading: false
      }));

      // Again something may have failed in the authClient.GetUser function, maybe the user's internet went out, or the server is down (HTTP status code 500).
    } catch(error) {
      console.error("Failed to authenticate user: ", error)

      setAuth((prev) => ({ 
        ...prev,
        is_loading: false,
        user: null,
        error: "Error occured in authClient GetUser."
      }));
    }
  }, [])

  return (
    <AuthenticateContext.Provider value={{
      ...auth,
      checkSession
    }}>
      {children}
    </AuthenticateContext.Provider>
  )
};

