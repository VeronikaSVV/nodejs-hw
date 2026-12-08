import createHttpError from 'http-errors';
import { saveFileToCloudinary } from '../utils/saveFileToCloudinary.js';

export const updateUserAvatar = async (req, res) => {
  if (!req.file) throw createHttpError(400, 'No file');
  const uploadedFile = await saveFileToCloudinary(req.file.buffer, req.user._id);
  req.user.avatar = uploadedFile.secure_url;
  await req.user.save();
  res.status(200).json({ url: uploadedFile.secure_url });
};
