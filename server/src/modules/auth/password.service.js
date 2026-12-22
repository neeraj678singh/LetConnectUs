
import argon2 from "argon2";

const passwordOptions = {
    type: argon2.argon2id,
    memoryCost: 19456, // 19 MiB
    timeCost: 2,
    parallelism: 1,
};

export async function hashPassword(password) {
    return argon2.hash(password, passwordOptions);
}

export async function verifyPassword(passwordHash, password) {
    return argon2.verify(passwordHash, password);
}
