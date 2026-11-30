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
  // The three owner-confirmed pillow-block photographs are shared family references;
  // the dimension-specific SKU is selected on the separate product page.
  { id:'sample-pillow-block-base-164', title:'کفی کامل یاتاقان', subtitle:'نمای مرجع خانواده — تصویر 164؛ ابعاد SKU را کنترل کنید', imageUrl:getProductImageUrl('e(164).png'), length:0,width:0,application:'',features:'' },
  { id:'sample-pillow-block-base-236', title:'کفی کامل یاتاقان', subtitle:'نمای مرجع خانواده — تصویر 236؛ ابعاد SKU را کنترل کنید', imageUrl:getProductImageUrl('e(236).png'), length:0,width:0,application:'',features:'' },
  { id:'sample-pillow-block-base-237', title:'کفی کامل یاتاقان', subtitle:'نمای مرجع خانواده — تصویر 237؛ ابعاد SKU را کنترل کنید', imageUrl:getProductImageUrl('e(237).png'), length:0,width:0,application:'',features:'' },
  { id:'sample-under-belt-guide-c', title:'ریل راهنما زیر تسمه c', subtitle:'تصویر تأییدشده خانواده؛ عمق را در محصول انتخاب کنید', imageUrl:getProductImageUrl('e(276).png'), length:0,width:0,application:'',features:'' },
];
