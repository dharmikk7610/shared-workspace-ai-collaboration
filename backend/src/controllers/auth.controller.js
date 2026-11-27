import * as authService from '../services/auth.service.js';

export async function register(req, res) {
  res.status(201).json(await authService.register(req.body));
}

export async function login(req, res) {
  res.json(await authService.login(req.body));
}

export async function me(req, res) {
  res.json({ user: req.user });
}

export async function updateMe(req, res) {
  res.json({ user: await authService.updateProfile(req.user.id, req.body) });
}

export async function changePassword(req, res) {
  await authService.changePassword(req.user.id, req.body);
  res.json({ message: 'Password updated' });
}
