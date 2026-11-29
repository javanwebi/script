import { getProductImageUrl } from '../assets/imagesproducts';

export interface IndustrialPresetSample {
  id: string;
  title: string;
  subtitle: string;
  imageUrl: string;
  length: number;
  width: number;
  pitch?: number;
  application: string;
  features: string;
}

export const INDUSTRIAL_PRESET_SAMPLES: IndustrialPresetSample[] = [
  // Only the two owner-approved family photos are available as guided examples.
  { id:'sample-pillow-block-base', title:'کفی کامل یاتاقان', subtitle:'تصویر تأییدشده خانواده؛ ابعاد را در محصول انتخاب کنید', imageUrl:getProductImageUrl('e(236).png'), length:0,width:0,application:'',features:'' },
  { id:'sample-under-belt-guide-c', title:'ریل راهنما زیر تسمه c', subtitle:'تصویر تأییدشده خانواده؛ عمق را در محصول انتخاب کنید', imageUrl:getProductImageUrl('e(276).png'), length:0,width:0,application:'',features:'' },
];
