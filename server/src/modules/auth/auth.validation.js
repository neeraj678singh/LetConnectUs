
import { z } from "zod";

export const registerSchema = z.object({
    username: z
        .string()
        .trim()
        .min(3, "Username must contain at least 3 characters")
        .max(24, "Username cannot exceed 24 characters")
        .regex(
            /^[A-Za-z0-9_]+$/,
            "Username can contain only letters, numbers and underscores"
        ),

    displayName: z
        .string()
        .trim()
        .min(1, "Display name is required")
        .max(50, "Display name cannot exceed 50 characters"),

    email: z
        .string()
        .trim()
        .email("Enter a valid email address")
        .max(254, "Email cannot exceed 254 characters"),

    password: z
        .string()
        .min(12, "Password must contain at least 12 characters")
        .max(128, "Password cannot exceed 128 characters"),
});

export const verifyEmailSchema = z.object({
    token: z
        .string()
        .length(64, "Invalid verification token")
        .regex(/^[a-fA-F0-9]{64}$/, "Invalid verification token"),
});

export const loginSchema = z.object({
    identifier: z.string().trim().min(1).max(254),
    password: z.string().min(1).max(128),
});