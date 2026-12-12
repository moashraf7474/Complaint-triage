"""Small synthetic training data (for learning only). Replace it with real data."""

CATEGORIES = ("delivery", "payment", "product", "account")
PREFIXES = ["", "لو سمحت ", "يا جماعة ", "مساء الخير، ", "بجد "]
SUFFIXES = ["", " ممكن حل؟", " ياريت ترد عليا", " من امبارح", " وانا زعلان جدا"]

EXAMPLES = {
    "delivery": ["الاوردر اتأخر ومجاش", "المندوب مجاش في الميعاد", "الشحنة لسه موصلتش",
                 "بقالي اسبوع مستني الطلب", "المندوب مش بيرد والاوردر متأخر", "الطلب راح عنوان غلط"],
    "payment": ["الفلوس اتخصمت مرتين", "دفعت بالفيزا والاوردر متأكدش", "عايز فلوسي ترجع",
                "اتسحب مني مبلغ زيادة", "المحفظة خصمت والطلب اتلغى", "الفاتورة فيها رسوم غلط"],
    "product": ["المنتج وصل مكسور", "المقاس غلط", "الحاجة اللي جت مش زي الصورة",
                "الجهاز مش بيشتغل", "الخامة وحشة جدا", "وصلني منتج تاني غير اللي طلبته"],
    "account": ["مش عارف ادخل على حسابي", "نسيت الباسورد ومفيش كود بيوصل", "الابليكيشن بيقفل لوحده",
                "عايز اغير رقم الموبايل", "الحساب اتقفل من غير سبب", "كود التفعيل مش بيجيلي"],
}


def base_rows() -> list[tuple[str, str, str]]:
    """(text, category, group): all variants of one base sentence share a group."""
    return [
        (p + text + s, category, text)
        for category, texts in EXAMPLES.items()
        for text in texts
        for p in PREFIXES
        for s in SUFFIXES
    ]
